// hooks/useDoneItems.ts

import { useState, useEffect, useRef } from "react";
import { supabase } from "@/lib/supabaseClient";

interface DoneItem {
  id: string;
  text: string;
  habitica_tag: string | null;
  habitica_send: boolean | null;
  habitica_id: string | null;
}

type UpdateStatus = "idle" | "saving" | "error";

interface UseDoneItemsReturn {
  items: DoneItem[];
  handleTextChange: (id: string, text: string) => void;
  handleBlur: (id: string) => Promise<void>;
  handleTagChange: (id: string, tagId: string | null) => Promise<void>;
  markAsSent: (id: string, habiticaId: string) => void;
  removeItem: (id: string) => Promise<void>;
  appendItems: (newItems: DoneItem[]) => void;
  updateStatus: UpdateStatus;
  updateError: string | null;
}

export function useDoneItems(initialItems: DoneItem[]): UseDoneItemsReturn {
  const [items, setItems] = useState<DoneItem[]>(initialItems);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>("idle");
  const [updateError, setUpdateError] = useState<string | null>(null);
  const savedTextById = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    if (initialItems.length > 0) {
      setItems(initialItems);
      for (const item of initialItems) {
        savedTextById.current.set(item.id, item.text);
      }
    }
  }, [initialItems]);

  const handleTextChange = (id: string, text: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, text } : item)),
    );
  };

  const handleBlur = async (id: string) => {
    const current = items.find((item) => item.id === id);
    const savedText = savedTextById.current.get(id);

    if (!current || savedText === undefined || current.text === savedText) return;

    setUpdateStatus("saving");
    setUpdateError(null);

    const { error } = await supabase
      .from("DoneItems")
      .update({ text: current.text })
      .eq("id", id);

    if (error) {
      setUpdateStatus("error");
      setUpdateError(error.message);
      return;
    }

    savedTextById.current.set(id, current.text);
    setUpdateStatus("idle");
  };

  const handleTagChange = async (id: string, tagId: string | null) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, habitica_tag: tagId } : item,
      ),
    );

    setUpdateStatus("saving");
    setUpdateError(null);

    const { error } = await supabase
      .from("DoneItems")
      .update({ habitica_tag: tagId })
      .eq("id", id);

    if (error) {
      setUpdateStatus("error");
      setUpdateError(error.message);
      return;
    }

    setUpdateStatus("idle");
  };

  const removeItem = async (id: string) => {
    const { error } = await supabase.from("DoneItems").delete().eq("id", id);

    if (error) {
      setUpdateStatus("error");
      setUpdateError(error.message);
      return;
    }

    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const markAsSent = (id: string, habiticaId: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, habitica_send: true, habitica_id: habiticaId }
          : item,
      ),
    );
  };

  const appendItems = (newItems: DoneItem[]) => {
    for (const item of newItems) {
      savedTextById.current.set(item.id, item.text);
    }
    setItems((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const unseenItems = newItems.filter((item) => !existingIds.has(item.id));
      return [...prev, ...unseenItems];
    });
  };

  return {
    items,
    handleTextChange,
    handleBlur,
    handleTagChange,
    markAsSent,
    removeItem,
    appendItems,
    updateStatus,
    updateError,
  };
}
