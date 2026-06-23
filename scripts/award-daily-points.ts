import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import { createClient } from "@supabase/supabase-js";
import WIN_CONDITIONS from "./win-conditions.ts";

const NEXT_PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const OPENROUTER_API_KEY = process.env.NEXT_PUBLIC_OPENROUTER_API_KEY;

if (!NEXT_PUBLIC_SUPABASE_URL || !NEXT_PUBLIC_SUPABASE_ANON_KEY || !OPENROUTER_API_KEY) {
  console.error(
    "Missing required environment variables: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_OPENROUTER_API_KEY"
  );
  process.exit(1);
}

const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY);

const today = new Date().toISOString().slice(0, 10);

interface AiAward {
  name: string;
  amount: number;
}

interface ValidatedAward {
  user_id: string;
  stat_type: string;
  amount: number;
  reason: string;
  conditionName: string;
}

interface UnawardedItem {
  id: string;
  text: string;
  category: string | null;
}

interface ActivitySummary {
  items: UnawardedItem[];
  categories: string[];
}

function stripMarkdownFences(text: string): string {
  return text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
}

async function findUsersWithUnawardedItems(): Promise<Map<string, string>> {
  // Returns a map of app user_id -> auth user_id for users with unawarded DoneItems
  const { data: unawardedItems, error } = await supabase
    .from("DoneItems")
    .select("list_id")
    .eq("awarded", false);

  if (error) {
    console.error("Error querying unawarded DoneItems:", error.message);
    return new Map();
  }

  const listIds = [...new Set((unawardedItems || []).map((r) => r.list_id).filter((id): id is string => id != null))];
  if (listIds.length === 0) return new Map();

  const { data: lists, error: listsErr } = await supabase
    .from("Lists")
    .select("upload_id")
    .in("id", listIds);

  if (listsErr) {
    console.error("Error querying Lists:", listsErr.message);
    return new Map();
  }

  const uploadIds = [...new Set((lists || []).map((r) => r.upload_id).filter((id): id is string => id != null))];
  if (uploadIds.length === 0) return new Map();

  const { data: uploads, error: uploadsErr } = await supabase
    .from("Uploads")
    .select("user_id")
    .in("id", uploadIds);

  if (uploadsErr) {
    console.error("Error querying Uploads:", uploadsErr.message);
    return new Map();
  }

  const appUserIds = [...new Set((uploads || []).map((r) => r.user_id).filter((id): id is string => id != null))];

  const userMap = new Map<string, string>();
  for (const appUserId of appUserIds) {
    const { data, error: authErr } = await supabase.rpc("get_auth_user_id", { app_user_id: appUserId });
    if (authErr || !data) {
      console.error(`Could not resolve auth user_id for app user ${appUserId}:`, authErr?.message);
      continue;
    }
    userMap.set(appUserId, data);
  }

  return userMap;
}

async function fetchUnawardedActivity(appUserId: string): Promise<ActivitySummary & { itemIds: string[] }> {
  const { data: uploads } = await supabase.from("Uploads").select("id").eq("user_id", appUserId);

  const uploadIds = (uploads || []).map((u) => u.id);
  if (uploadIds.length === 0) return { items: [], categories: [], itemIds: [] };

  const { data: lists } = await supabase.from("Lists").select("id").in("upload_id", uploadIds);

  const listIds = (lists || []).map((l) => l.id);
  if (listIds.length === 0) return { items: [], categories: [], itemIds: [] };

  const { data: doneItems, error } = await supabase
    .from("DoneItems")
    .select("id, text, category")
    .in("list_id", listIds)
    .eq("awarded", false);

  if (error) {
    console.error(`Error fetching unawarded DoneItems for user ${appUserId}:`, error.message);
    return { items: [], categories: [], itemIds: [] };
  }

  const items: UnawardedItem[] = (doneItems || []).map((i) => ({
    id: i.id,
    text: i.text,
    category: i.category ?? null,
  }));
  const categories = [...new Set(items.map((i) => i.category).filter((c): c is string => c != null))];
  const itemIds = items.map((i) => i.id);

  return { items, categories, itemIds };
}

async function callOpenRouter(
  activitySummary: ActivitySummary,
  conditionsForPrompt: { name: string; description: string }[]
): Promise<string> {
  const systemMessage = `You are evaluating a user's task activity against a list of win conditions.
Return ONLY a valid JSON array of the conditions that were met. Each element must have exactly two fields:
- "name": the exact condition name from the provided list (do not invent new names)
- "amount": a single integer representing how many points to award, appropriate to the level of activity

Return no preamble, no markdown fences, no explanation — only the raw JSON array.
If no conditions were met, return an empty array: []`;

  const userMessage = `User activity:
Total tasks completed: ${activitySummary.items.length}
Categories used: ${activitySummary.categories.length > 0 ? activitySummary.categories.join(", ") : "none recorded"}
Tasks:
${activitySummary.items.map((i, idx) => `${idx + 1}. ${i.text}${i.category ? ` [${i.category}]` : ""}`).join("\n")}

Win conditions to evaluate:
${conditionsForPrompt.map((c) => `- name: "${c.name}"\n  description: ${c.description}`).join("\n")}

Return only the conditions that were met as a JSON array with "name" and "amount" fields.`;

  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENROUTER_API_KEY}`,
    },
    body: JSON.stringify({
      model: "anthropic/claude-haiku-4-5",
      max_tokens: 1000,
      messages: [
        { role: "system", content: systemMessage },
        { role: "user", content: userMessage },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`OpenRouter error: ${response.status} — ${errText}`);
  }

  const data = await response.json();
  return data.choices[0].message.content;
}

async function markItemsAwarded(itemIds: string[]): Promise<void> {
  const { error } = await supabase.from("DoneItems").update({ awarded: true }).in("id", itemIds);
  if (error) {
    console.error(`Failed to mark items as awarded:`, error.message);
  }
}

async function processUser(appUserId: string, authUserId: string) {
  const activity = await fetchUnawardedActivity(appUserId);

  if (activity.items.length === 0) {
    console.log(`User ${appUserId}: no unawarded items, skipping.`);
    return null;
  }

  const conditionsForPrompt = WIN_CONDITIONS.map((c) => ({
    name: c.name,
    description: c.description,
  }));

  let rawContent: string;
  try {
    rawContent = await callOpenRouter(activity, conditionsForPrompt);
  } catch (err) {
    console.error(`User ${appUserId}: OpenRouter call failed — ${(err as Error).message}`);
    return null;
  }

  let aiAwards: AiAward[];
  try {
    const cleaned = stripMarkdownFences(rawContent);
    aiAwards = JSON.parse(cleaned);
    if (!Array.isArray(aiAwards)) throw new Error("Response is not an array");
  } catch (err) {
    console.error(`User ${appUserId}: Failed to parse AI response — ${(err as Error).message}`);
    console.error("Raw content was:", rawContent!);
    return null;
  }

  const validatedAwards: ValidatedAward[] = [];
  for (const award of aiAwards) {
    const condition = WIN_CONDITIONS.find((c) => c.name === award.name);
    if (!condition) {
      console.warn(`User ${appUserId}: AI returned unknown condition "${award.name}" — discarding.`);
      continue;
    }
    const clampedAmount = Math.max(
      condition.min_amount,
      Math.min(condition.max_amount, Math.round(award.amount))
    );
    validatedAwards.push({
      user_id: authUserId,
      stat_type: condition.stat_type,
      amount: clampedAmount,
      reason: `award:${today}:${condition.name}`,
      conditionName: condition.name,
    });
  }

  // Mark items awarded before writing stats so a crash mid-write doesn't re-award on next run
  await markItemsAwarded(activity.itemIds);

  if (validatedAwards.length === 0) {
    console.log(`User ${appUserId}: no conditions met.`);
    return { awarded: [] as ValidatedAward[] };
  }

  const ledgerRows = validatedAwards.map(({ conditionName: _drop, ...row }) => row);
  const { error: insertErr } = await supabase.from("StatLedger").insert(ledgerRows);

  if (insertErr) {
    console.error(`User ${appUserId}: StatLedger insert failed — ${insertErr.message}`);
    return null;
  }

  const { data: statsRow, error: statsErr } = await supabase
    .from("UserStats")
    .select("user_id, acorns, wonder, magic")
    .eq("user_id", authUserId)
    .maybeSingle();

  if (statsErr) {
    console.error(`User ${appUserId}: Failed to read UserStats — ${statsErr.message}`);
    return { awarded: validatedAwards };
  }

  const totals: Record<string, number> = { acorns: 0, wonder: 0, magic: 0 };
  for (const award of validatedAwards) {
    totals[award.stat_type] = (totals[award.stat_type] ?? 0) + award.amount;
  }

  if (!statsRow) {
    const { error: insertStatsErr } = await supabase.from("UserStats").insert({
      user_id: authUserId,
      level: 1,
      acorns: totals.acorns,
      wonder: totals.wonder,
      magic: totals.magic,
    });
    if (insertStatsErr) {
      console.error(`User ${appUserId}: Failed to insert UserStats — ${insertStatsErr.message}`);
    }
  } else {
    const updates: Record<string, number> = {};
    if (totals.acorns) updates.acorns = statsRow.acorns + totals.acorns;
    if (totals.wonder) updates.wonder = statsRow.wonder + totals.wonder;
    if (totals.magic) updates.magic = statsRow.magic + totals.magic;

    if (Object.keys(updates).length > 0) {
      const { error: updateErr } = await supabase
        .from("UserStats")
        .update(updates)
        .eq("user_id", authUserId);
      if (updateErr) {
        console.error(`User ${appUserId}: Failed to update UserStats — ${updateErr.message}`);
      }
    }
  }

  if (totals.wonder) {
    const { error: levelUpErr } = await supabase.rpc("check_and_level_up", {
      p_user_id: authUserId,
    });
    if (levelUpErr) {
      console.error(`User ${appUserId}: check_and_level_up failed — ${levelUpErr.message}`);
    }
  }

  return { awarded: validatedAwards, totals };
}

async function main() {
  console.log(`\n=== Points Award — ${today} ===\n`);

  const userMap = await findUsersWithUnawardedItems();
  if (userMap.size === 0) {
    console.log("No users with unawarded items. Exiting.");
    return;
  }

  console.log(`Found ${userMap.size} user(s) with unawarded items.\n`);

  let totalProcessed = 0;
  let totalAwards = 0;

  for (const [appUserId, authUserId] of userMap) {
    const result = await processUser(appUserId, authUserId);
    if (!result) {
      console.log(`User ${appUserId}: processing failed — see errors above.`);
      continue;
    }

    totalProcessed++;
    totalAwards += result.awarded.length;

    if (result.awarded.length === 0) continue;

    const wonderTotal = result.awarded.filter((a) => a.stat_type === "wonder").reduce((sum, a) => sum + a.amount, 0);
    const magicTotal = result.awarded.filter((a) => a.stat_type === "magic").reduce((sum, a) => sum + a.amount, 0);
    const acornsTotal = result.awarded.filter((a) => a.stat_type === "acorns").reduce((sum, a) => sum + a.amount, 0);

    const parts: string[] = [];
    if (wonderTotal) parts.push(`wonder +${wonderTotal}`);
    if (magicTotal) parts.push(`magic +${magicTotal}`);
    if (acornsTotal) parts.push(`acorns +${acornsTotal}`);

    const conditionNames = result.awarded.map((a) => a.conditionName).join(", ");
    console.log(`User ${appUserId}: awarded ${result.awarded.length} condition(s) [${conditionNames}] — ${parts.join(", ")}`);
  }

  console.log(`\n=== Summary: ${totalProcessed} processed, ${totalAwards} total awards written ===`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
