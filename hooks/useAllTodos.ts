import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabaseClient";

export interface MergedTodoItem {
  source: "local" | "habitica";
  id: string | null;
  habiticaId: string;
  text: string;
  habiticaTag: string | null;
  todoListId: string | null;
}

interface UseAllTodosReturn {
  items: MergedTodoItem[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useAllTodos(
  userId: string,
  habiticaUserId: string,
  habiticaApiToken: string,
): UseAllTodosReturn {
  const [items, setItems] = useState<MergedTodoItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    if (!userId) return;

    setIsLoading(true);
    setError(null);

    try {
      const localPromise = supabase
        .from("TodoItems")
        .select("id, text, habitica_tag, habitica_id, todo_list_id")
        .eq("user_id", userId);

      const habiticaPromise =
        habiticaUserId && habiticaApiToken
          ? fetch("https://habitica.com/api/v3/tasks/user?type=todos", {
              headers: {
                "x-api-user": habiticaUserId,
                "x-api-key": habiticaApiToken,
                "x-client": `${habiticaUserId}-habiticaslack`,
              },
            })
          : Promise.resolve(null);

      const [localResult, habiticaResponse] = await Promise.all([localPromise, habiticaPromise]);

      if (localResult.error) throw new Error(localResult.error.message);

      const localItems: MergedTodoItem[] = (localResult.data ?? []).map((row) => ({
        source: "local" as const,
        id: row.id,
        habiticaId: row.habitica_id ?? "",
        text: row.text ?? "",
        habiticaTag: row.habitica_tag,
        todoListId: row.todo_list_id,
      }));

      const localHabiticaIds = new Set(localItems.map((i) => i.habiticaId).filter(Boolean));

      let habiticaNativeItems: MergedTodoItem[] = [];

      if (habiticaResponse) {
        if (habiticaResponse.status === 429) {
          throw new Error("Habitica rate limit reached.");
        }
        if (!habiticaResponse.ok) {
          throw new Error(`Habitica error: ${habiticaResponse.status}`);
        }

        const habiticaJson = await habiticaResponse.json();
        const allHabiticaTasks: Array<{
          id: string;
          text: string;
          completed: boolean;
          tags: string[];
        }> = habiticaJson.data ?? [];

        habiticaNativeItems = allHabiticaTasks
          .filter((t) => !t.completed && !localHabiticaIds.has(t.id))
          .map((t) => ({
            source: "habitica" as const,
            id: null,
            habiticaId: t.id,
            text: t.text,
            habiticaTag: t.tags[0] ?? null,
            todoListId: null,
          }));
      }

      setItems([...localItems, ...habiticaNativeItems]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load todos");
    } finally {
      setIsLoading(false);
    }
  }, [userId, habiticaUserId, habiticaApiToken]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  return { items, isLoading, error, refetch: fetchAll };
}
