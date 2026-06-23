"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { useAllTodos } from "@/hooks/useAllTodos";
import { useTodoItems } from "@/hooks/useTodoItems";
import { useTodoComplete } from "@/hooks/useTodoComplete";
import { useHabiticaTags } from "@/hooks/useHabiticaTags";
import { TodoItemRow } from "@/components/TodoItemRow";
import { ManualTodoCreateForm } from "@/components/ManualTodoCreateForm";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { supabase } from "@/lib/supabaseClient";

interface CompletedTodo {
  id: string;
  text: string | null;
  habitica_tag: string | null;
  created_at: string;
}

export default function TodosPage() {
  const { currentUser, authUser, isRehydrating } = useUser();
  const router = useRouter();

  const { items: fetchedItems, isLoading, error, refetch } = useAllTodos(
    currentUser?.id ?? "",
    currentUser?.habitica_user_id ?? "",
    currentUser?.habitica_api_token ?? "",
  );

  const [isCreating, setIsCreating] = useState(false);
  const [completedTodos, setCompletedTodos] = useState<CompletedTodo[]>([]);
  const [completedLoading, setCompletedLoading] = useState(false);

  const {
    tags,
    createTag,
    isLoading: tagsLoading,
    createLoading,
    error: tagsError,
  } = useHabiticaTags(
    currentUser?.habitica_user_id ?? "",
    currentUser?.habitica_api_token ?? "",
  );

  const { items, handleTagChange, updateStatus, updateError } = useTodoItems(
    fetchedItems,
    currentUser?.habitica_user_id ?? "",
    currentUser?.habitica_api_token ?? "",
  );

  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());

  const { completeItem, completingIds, completeErrors } = useTodoComplete(
    currentUser?.habitica_user_id ?? "",
    currentUser?.habitica_api_token ?? "",
    currentUser?.id,
  );

  const fetchCompletedTodos = useCallback(async () => {
    if (!currentUser?.id) return;
    setCompletedLoading(true);

    const { data } = await supabase
      .from("DoneItems")
      .select("id, text, habitica_tag, created_at")
      .eq("user_id", currentUser.id)
      .is("list_id", null)
      .order("created_at", { ascending: false });

    setCompletedTodos(data ?? []);
    setCompletedLoading(false);
  }, [currentUser?.id]);

  useEffect(() => {
    if (isRehydrating) return;
    if (!authUser) return;
    if (!currentUser) router.push("/profile");
  }, [currentUser, authUser, isRehydrating, router]);

  useEffect(() => {
    if (currentUser?.id) fetchCompletedTodos();
  }, [currentUser?.id, fetchCompletedTodos]);

  if (isRehydrating) return null;
  if (!currentUser) return null;

  const pendingItems = items.filter((item) => !completedIds.has(item.habiticaId));

  const handleComplete = (habiticaId: string) => {
    const found = items.find((i) => i.habiticaId === habiticaId);
    if (!found) return;
    completeItem(
      {
        id: found.id,
        habiticaId: found.habiticaId,
        text: found.text,
        habiticaTag: found.habiticaTag,
        todoListId: found.todoListId,
      },
      (id) => {
        setCompletedIds((prev) => new Set(prev).add(id));
        fetchCompletedTodos();
      },
    );
  };

  return (
    <main className="flex min-h-screen flex-col items-center gap-8 p-8">
      <div className="flex w-full max-w-lg items-center justify-between gap-2">
        <h1 className="font-display text-3xl text-bark">your to-dos</h1>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setIsCreating((prev) => !prev)}>
            {isCreating ? "cancel" : "new manual list"}
          </Button>
          <button
            onClick={refetch}
            className="text-sm text-bark/60 transition-colors hover:text-bark"
            disabled={isLoading}
          >
            {isLoading ? "loading..." : "refresh"}
          </button>
        </div>
      </div>

      {isCreating && (
        <div className="w-full max-w-lg">
          <ManualTodoCreateForm
            tags={tags}
            createTag={createTag}
            tagsLoading={tagsLoading}
            createLoading={createLoading}
            tagsError={tagsError}
            userId={currentUser.id}
            habiticaUserId={currentUser.habitica_user_id ?? ""}
            habiticaApiToken={currentUser.habitica_api_token ?? ""}
            onCancel={() => setIsCreating(false)}
          />
        </div>
      )}

      {error && <p className="text-sm text-berry">{error}</p>}

      {isLoading && !items.length && (
        <p className="text-sm text-bark/60">gathering your to-dos...</p>
      )}

      {!isLoading && !error && items.length === 0 && (
        <p className="text-sm text-bark/60">
          no to-dos yet — upload a to-do list or add tasks in habitica to get started.
        </p>
      )}

      {updateStatus === "error" && (
        <p className="text-sm text-berry">{updateError?.toLowerCase()}</p>
      )}

      {pendingItems.length > 0 && (
        <Card className="flex w-full max-w-lg flex-col gap-3">
          {pendingItems.map((item) => (
            <TodoItemRow
              key={item.habiticaId}
              habiticaId={item.habiticaId}
              text={item.text}
              tagId={item.habiticaTag}
              tags={tagsLoading ? [] : tags}
              isCompleting={completingIds.has(item.habiticaId)}
              isCompleted={completedIds.has(item.habiticaId)}
              completeError={completeErrors[item.habiticaId] ?? null}
              onTagChange={handleTagChange}
              onComplete={handleComplete}
            />
          ))}
        </Card>
      )}

      <div className="w-full max-w-lg">
        <p className="mb-2 text-sm font-medium text-bark/70">completed</p>
        {completedLoading && (
          <p className="text-sm text-bark/60">gathering completed to-dos...</p>
        )}
        {!completedLoading && completedTodos.length === 0 && (
          <p className="text-sm text-bark/60">nothing completed yet.</p>
        )}
        {completedTodos.length > 0 && (
          <Card className="flex flex-col gap-3">
            {completedTodos.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2 rounded-lg border border-bark/15 bg-parchment/60 p-3"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-3.5 w-3.5 shrink-0 text-moss"
                  aria-hidden="true"
                >
                  <path d="M5 13l4 4L19 7" />
                </svg>
                <span className="flex-1 text-sm text-bark/50 line-through">{item.text}</span>
                {item.habitica_tag && (
                  <span className="text-xs text-bark/40">
                    {tags.find((t) => t.id === item.habitica_tag)?.name ?? ""}
                  </span>
                )}
              </div>
            ))}
          </Card>
        )}
      </div>
    </main>
  );
}
