import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";

interface TodoCompleteItem {
  id: string | null;
  habiticaId: string;
  text: string;
  habiticaTag: string | null;
  todoListId: string | null;
}

interface UseTodoCompleteReturn {
  completeItem: (item: TodoCompleteItem, onCompleted: (habiticaId: string) => void) => Promise<void>;
  completingIds: Set<string>;
  completeErrors: Record<string, string>;
}

export function useTodoComplete(
  habiticaUserId: string,
  habiticaApiToken: string,
  userId?: string,
): UseTodoCompleteReturn {
  const [completingIds, setCompletingIds] = useState<Set<string>>(new Set());
  const [completeErrors, setCompleteErrors] = useState<Record<string, string>>({});

  const completeItem = async (
    item: TodoCompleteItem,
    onCompleted: (habiticaId: string) => void,
  ): Promise<void> => {
    setCompletingIds((prev) => new Set(prev).add(item.habiticaId));
    setCompleteErrors((prev) => {
      const next = { ...prev };
      delete next[item.habiticaId];
      return next;
    });

    const headers = {
      "Content-Type": "application/json",
      "x-api-user": habiticaUserId,
      "x-api-key": habiticaApiToken,
      "x-client": `${habiticaUserId}-habiticaslack`,
    };

    try {
      const scoreResponse = await fetch(
        `https://habitica.com/api/v3/tasks/${item.habiticaId}/score/up`,
        { method: "POST", headers },
      );

      if (scoreResponse.status === 429) {
        throw new Error("Habitica rate limit reached. Please wait a minute before trying again.");
      }
      if (!scoreResponse.ok) {
        throw new Error(`Habitica error: ${scoreResponse.status}`);
      }

      const { error: doneItemError } = await supabase.from("DoneItems").insert({
        text: item.text,
        habitica_tag: item.habiticaTag,
        habitica_id: item.habiticaId,
        habitica_send: true,
        list_id: null,
        user_id: userId ?? null,
      });

      if (doneItemError) {
        throw new Error(`Failed to save done item: ${doneItemError.message}`);
      }

      if (item.id) {
        const { error: deleteError } = await supabase
          .from("TodoItems")
          .delete()
          .eq("id", item.id);

        if (deleteError) {
          throw new Error(`Failed to remove todo item: ${deleteError.message}`);
        }
      }

      if (item.todoListId) {
        const { count } = await supabase
          .from("TodoItems")
          .select("id", { count: "exact", head: true })
          .eq("todo_list_id", item.todoListId);

        if (count === 0) {
          await supabase
            .from("TodoLists")
            .update({ completed_at: new Date().toISOString() })
            .eq("id", item.todoListId);
        }
      }

      onCompleted(item.habiticaId);
    } catch (err) {
      setCompleteErrors((prev) => ({
        ...prev,
        [item.habiticaId]: err instanceof Error ? err.message : "Failed to complete item",
      }));
    } finally {
      setCompletingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.habiticaId);
        return next;
      });
    }
  };

  return { completeItem, completingIds, completeErrors };
}
