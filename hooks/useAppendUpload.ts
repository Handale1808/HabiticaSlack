import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { stripMarkdownFences } from "@/lib/uploadUtils";

type AppendStatus = "idle" | "loading" | "success" | "error";

interface DoneItem {
  id: string;
  text: string;
  habitica_tag: string | null;
  habitica_send: boolean | null;
  habitica_id: string | null;
}

interface UseAppendUploadReturn {
  appendUpload: (
    file: File,
    userId: string,
    listId: string,
    habiticaTagId?: string | null,
  ) => Promise<DoneItem[]>;
  status: AppendStatus;
  errorMessage: string | null;
}

export function useAppendUpload(): UseAppendUploadReturn {
  const [status, setStatus] = useState<AppendStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const appendUpload = async (
    file: File,
    userId: string,
    listId: string,
    habiticaTagId: string | null = null,
  ): Promise<DoneItem[]> => {
    setStatus("loading");
    setErrorMessage(null);

    try {
      // Upload image first so we can pass a real URL to the AI (Bedrock drops base64 data URIs)
      const storagePath = `${userId}/${Date.now()}-${file.name}`;

      const { error: storageError } = await supabase.storage
        .from("uploads")
        .upload(storagePath, file, { contentType: file.type });

      if (storageError) {
        throw new Error(`Storage error: ${storageError.message}`);
      }

      const { data: signedUrlData, error: signedUrlError } =
        await supabase.storage
          .from("uploads")
          .createSignedUrl(storagePath, 60 * 60 * 24 * 365);

      if (signedUrlError) {
        throw new Error(`Signed URL error: ${signedUrlError.message}`);
      }

      const imageUrl = signedUrlData.signedUrl;

      const { data: trainingData } = await supabase
        .from("Lists")
        .select("Uploads!Lists_upload_id_fkey(image_url)")
        .eq("use_for_training", true)
        .eq("Uploads.user_id", userId)
        .limit(5)
        .order("created_at", { ascending: false });

      const exampleMessages = (trainingData ?? []).flatMap((row) => {
        const upload = Array.isArray(row.Uploads) ? row.Uploads[0] : row.Uploads;
        if (!upload?.image_url) return [];
        return [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: 'Transcribe this handwritten done list as JSON. Return only: { "tasks": [ { "text": "..." } ] }',
              },
              {
                type: "image_url",
                image_url: { url: upload.image_url },
              },
            ],
          },
          {
            role: "assistant",
            content: JSON.stringify({ tasks: [{ text: "example task" }] }),
          },
        ];
      });

      const openRouterResponse = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.NEXT_PUBLIC_OPENROUTER_API_KEY}`,
          },
          body: JSON.stringify({
            model: "anthropic/claude-haiku-4-5",
            provider: { order: ["Anthropic"], allow_fallbacks: false },
            messages: [
              ...exampleMessages,
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: 'You are analysing a handwritten done list. Transcribe every item you can make out, even if the handwriting is messy — do your best to guess unclear words rather than skipping them. Return only valid JSON:\n{\n  "tasks": [\n    {\n      "text": "Updated payment form"\n    }\n  ]\n}',
                  },
                  {
                    type: "image_url",
                    image_url: { url: imageUrl },
                  },
                ],
              },
            ],
          }),
        },
      );

      if (!openRouterResponse.ok) {
        const errText = await openRouterResponse.text();
        throw new Error(
          `OpenRouter error: ${openRouterResponse.status} — ${errText}`,
        );
      }

      const rawAiResponse = await openRouterResponse.json();

      const { error: dbError } = await supabase
        .from("Uploads")
        .insert({
          user_id: userId,
          image_url: imageUrl,
          ai_response: rawAiResponse,
        });

      if (dbError) {
        throw new Error(`Database error: ${dbError.message}`);
      }

      const rawContent: string = rawAiResponse.choices[0].message.content;
      console.log("[useAppendUpload] raw content:", rawContent);
      const cleaned = stripMarkdownFences(rawContent);

      let tasks: Array<{ text: string }>;
      try {
        const parsed = JSON.parse(cleaned);
        tasks = parsed.tasks;
      } catch {
        throw new Error("Failed to parse AI response JSON");
      }

      if (!Array.isArray(tasks) || tasks.length === 0) {
        throw new Error("No tasks found in image");
      }

      const doneItemRows = tasks.map((task) => ({
        list_id: listId,
        text: task.text,
        habitica_tag: habiticaTagId,
      }));

      const { data: insertedItems, error: doneItemsError } = await supabase
        .from("DoneItems")
        .insert(doneItemRows)
        .select("id, text, habitica_tag, habitica_send, habitica_id");

      if (doneItemsError || !insertedItems) {
        throw new Error(
          `DoneItems insert error: ${doneItemsError?.message ?? "No data returned"}`,
        );
      }

      setStatus("success");
      return insertedItems;
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "An unexpected error occurred",
      );
      setStatus("error");
      return [];
    }
  };

  return { appendUpload, status, errorMessage };
}