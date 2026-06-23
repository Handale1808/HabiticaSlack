import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";

type ManualTodoStep = "input" | "review";
type ManualTodoStatus = "idle" | "saving" | "success" | "error";

interface DraftItem {
  draftId: string;
  text: string;
  tagId: string | null;
}

interface UseManualTodoCreateReturn {
  step: ManualTodoStep;
  drafts: DraftItem[];
  status: ManualTodoStatus;
  error: string | null;
  newTodoListId: string | null;
  handleTextareaSubmit: (rawText: string, defaultTagId: string | null) => void;
  handleDraftTagChange: (draftId: string, tagId: string | null) => void;
  saveTodoList: (userId: string, habiticaUserId: string, habiticaApiToken: string) => Promise<void>;
  resetToInput: () => void;
}

export function useManualTodoCreate(): UseManualTodoCreateReturn {
  const [step, setStep] = useState<ManualTodoStep>("input");
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [status, setStatus] = useState<ManualTodoStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [newTodoListId, setNewTodoListId] = useState<string | null>(null);

  const handleTextareaSubmit = (rawText: string, defaultTagId: string | null): void => {
    const lines = rawText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const parsed: DraftItem[] = lines.map((text, index) => ({
      draftId: `draft-${index}-${Date.now()}`,
      text,
      tagId: defaultTagId,
    }));

    setDrafts(parsed);
    setStep("review");
  };

  const handleDraftTagChange = (draftId: string, tagId: string | null): void => {
    setDrafts((prev) =>
      prev.map((draft) => (draft.draftId === draftId ? { ...draft, tagId } : draft)),
    );
  };

  const saveTodoList = async (
    userId: string,
    habiticaUserId: string,
    habiticaApiToken: string,
  ): Promise<void> => {
    setStatus("saving");
    setError(null);

    const { data: todoListData, error: todoListError } = await supabase
      .from("TodoLists")
      .insert({ user_id: userId })
      .select("id")
      .single();

    if (todoListError || !todoListData) {
      setStatus("error");
      setError(todoListError?.message ?? "No data returned from TodoLists insert");
      return;
    }

    const headers = {
      "Content-Type": "application/json",
      "x-api-user": habiticaUserId,
      "x-api-key": habiticaApiToken,
      "x-client": `${habiticaUserId}-habiticaslack`,
    };

    const createdTasks: Array<{ draftId: string; text: string; tagId: string | null; habiticaId: string }> = [];

    for (const draft of drafts) {
      const response = await fetch("https://habitica.com/api/v3/tasks/user", {
        method: "POST",
        headers,
        body: JSON.stringify({
          type: "todo",
          text: draft.text,
          tags: draft.tagId ? [draft.tagId] : [],
        }),
      });

      if (response.status === 429) {
        setStatus("error");
        setError("Habitica rate limit reached. Please wait a minute before trying again.");
        return;
      }
      if (!response.ok) {
        setStatus("error");
        setError(`Habitica error: ${response.status}`);
        return;
      }

      const json = await response.json();
      createdTasks.push({ draftId: draft.draftId, text: draft.text, tagId: draft.tagId, habiticaId: json.data.id });
    }

    const todoItemRows = createdTasks.map((t) => ({
      todo_list_id: todoListData.id,
      user_id: userId,
      text: t.text,
      habitica_id: t.habiticaId,
      habitica_tag: t.tagId,
    }));

    const { error: insertError } = await supabase.from("TodoItems").insert(todoItemRows);

    if (insertError) {
      setStatus("error");
      setError(insertError.message);
      return;
    }

    setStatus("success");
    setNewTodoListId(todoListData.id);
  };

  const resetToInput = (): void => {
    setStep("input");
    setDrafts([]);
    setStatus("idle");
    setError(null);
    setNewTodoListId(null);
  };

  return {
    step,
    drafts,
    status,
    error,
    newTodoListId,
    handleTextareaSubmit,
    handleDraftTagChange,
    saveTodoList,
    resetToInput,
  };
}
