import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabaseClient";

interface TodoItem {
  id: string | null;
  habiticaId: string;
  text: string;
  habiticaTag: string | null;
  todoListId: string | null;
}

type UpdateStatus = "idle" | "saving" | "error";

interface UseTodoItemsReturn {
  items: TodoItem[];
  handleTagChange: (habiticaId: string, tagId: string | null) => Promise<void>;
  updateStatus: UpdateStatus;
  updateError: string | null;
}

export function useTodoItems(
  initialItems: TodoItem[],
  habiticaUserId: string,
  habiticaApiToken: string,
): UseTodoItemsReturn {
  const [items, setItems] = useState<TodoItem[]>(initialItems);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>("idle");
  const [updateError, setUpdateError] = useState<string | null>(null);

  useEffect(() => {
    if (initialItems.length > 0) {
      setItems(initialItems);
    }
  }, [initialItems]);

  const handleTagChange = async (habiticaId: string, tagId: string | null): Promise<void> => {
    setItems((prev) =>
      prev.map((item) =>
        item.habiticaId === habiticaId ? { ...item, habiticaTag: tagId } : item,
      ),
    );

    setUpdateStatus("saving");
    setUpdateError(null);

    try {
      const habiticaResponse = await fetch(
        `https://habitica.com/api/v3/tasks/${habiticaId}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-api-user": habiticaUserId,
            "x-api-key": habiticaApiToken,
            "x-client": `${habiticaUserId}-habiticaslack`,
          },
          body: JSON.stringify({ tags: tagId ? [tagId] : [] }),
        },
      );

      if (!habiticaResponse.ok) {
        throw new Error(`Habitica error: ${habiticaResponse.status}`);
      }

      const localItem = items.find((i) => i.habiticaId === habiticaId);
      if (localItem?.id) {
        const { error } = await supabase
          .from("TodoItems")
          .update({ habitica_tag: tagId })
          .eq("id", localItem.id);

        if (error) throw new Error(error.message);
      }

      setUpdateStatus("idle");
    } catch (err) {
      setUpdateStatus("error");
      setUpdateError(err instanceof Error ? err.message : "Failed to update tag");
    }
  };

  return { items, handleTagChange, updateStatus, updateError };
}
