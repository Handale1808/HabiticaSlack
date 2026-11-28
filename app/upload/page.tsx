// app/upload/page.tsx

"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useUpload } from "@/hooks/useUpload";
import { useTodoUpload } from "@/hooks/useTodoUpload";
import { useUser } from "@/context/UserContext";
import { useDoneItems } from "@/hooks/useDoneItems";
import { useTodoItems } from "@/hooks/useTodoItems";
import { useTodoComplete } from "@/hooks/useTodoComplete";
import { DoneItemRow } from "@/components/DoneItemRow";
import { TodoItemRow } from "@/components/TodoItemRow";
import { useHabiticaTags } from "@/hooks/useHabiticaTags";
import { useHabiticaSend } from "@/hooks/useHabiticaSend";
import { useSlackSend } from "@/hooks/useSlackSend";
import { SendAllButton } from "@/components/SendAllButton";
import { SlackSendBlock } from "@/components/SlackSendBlock";
import { UploadForm } from "@/components/UploadForm";
import { AppendUploadButton } from "@/components/AppendUploadButton";
import { Toggle } from "@/components/ui/Toggle";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DecorativeAsset } from "@/components/decorative/DecorativeAsset";

type Mode = "done" | "todo";

export default function UploadPage() {
  const [mode, setMode] = useState<Mode>("done");

  const { upload, reset, status, doneItems, listId, errorMessage } = useUpload();
  const {
    upload: uploadTodo,
    reset: resetTodo,
    status: todoStatus,
    todoItems,
    errorMessage: todoErrorMessage,
  } = useTodoUpload();

  const { currentUser, authUser, isRehydrating } = useUser();
  const router = useRouter();
  const [selectedDate, setSelectedDate] = useState<Date | null>(() => new Date());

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

  const {
    items: doneItemsState,
    handleTextChange,
    handleBlur,
    handleTagChange: handleDoneTagChange,
    markAsSent,
    appendItems,
    updateStatus,
    updateError,
  } = useDoneItems(doneItems);

  const todoInitialItems = useMemo(
    () =>
      todoItems.map((item) => ({
        id: item.id,
        habiticaId: item.habitica_id,
        text: item.text,
        habiticaTag: item.habitica_tag,
        todoListId: item.todo_list_id,
      })),
    [todoItems],
  );

  const {
    items: todoItemsState,
    handleTagChange: handleTodoTagChange,
    updateStatus: todoUpdateStatus,
    updateError: todoUpdateError,
  } = useTodoItems(
    todoInitialItems,
    currentUser?.habitica_user_id ?? "",
    currentUser?.habitica_api_token ?? "",
  );

  const [completedTodoIds, setCompletedTodoIds] = useState<Set<string>>(new Set());

  const { completeItem, completingIds, completeErrors } = useTodoComplete(
    currentUser?.habitica_user_id ?? "",
    currentUser?.habitica_api_token ?? "",
    currentUser?.id,
  );

  const { sendItem, sendingIds, sendErrors } = useHabiticaSend(
    currentUser?.habitica_user_id ?? "",
    currentUser?.habitica_api_token ?? "",
    markAsSent,
  );

  const {
    triggerEnrichment,
    startCollecting,
    enrichedItems,
    done,
    nextText,
    blockedText,
    availableCategories,
    handleCategoryChange,
    handleDoneChange,
    handleNextTextChange,
    handleBlockedTextChange,
    doneAdditions,
    next,
    blocked,
    handleDoneAdditionsChange,
    handleNextChange,
    handleBlockedChange,
    confirmSend,
    cancelPreview,
    enrichmentStatus,
    enrichmentError,
  } = useSlackSend(listId ?? "", doneItemsState);

  useEffect(() => {
    if (isRehydrating) return;
    if (!authUser) return;
    if (!currentUser) router.push("/profile");
  }, [currentUser, authUser, isRehydrating, router]);

  if (isRehydrating) return null;
  if (!currentUser) return null;

  const handleModeChange = (isTodo: boolean) => {
    reset();
    resetTodo();
    setCompletedTodoIds(new Set());
    setMode(isTodo ? "todo" : "done");
  };

  const handleReset = () => {
    if (mode === "done") {
      reset();
    } else {
      resetTodo();
      setCompletedTodoIds(new Set());
    }
  };

  const handleItemsAppended = (newItems: typeof doneItemsState) => {
    appendItems(newItems);
    if (
      enrichmentStatus === "preview" ||
      enrichmentStatus === "error" ||
      enrichmentStatus === "success"
    ) {
      cancelPreview();
    }
  };

  const isDoneSuccess = status === "success" && mode === "done";
  const isTodoSuccess = todoStatus === "success" && mode === "todo";
  const isSuccess = isDoneSuccess || isTodoSuccess;

  const isLoading = mode === "done" ? status === "loading" : todoStatus === "loading";
  const activeError = mode === "done" ? errorMessage : todoErrorMessage;

  return (
    <main className="relative flex min-h-screen flex-col items-center gap-8 overflow-hidden p-8">
      <div className="pointer-events-none absolute inset-x-0 top-0 hidden justify-between px-6 sm:flex">
        <DecorativeAsset slot="tree-border-left" aspectRatio="1 / 1" className="w-28" />
        <DecorativeAsset slot="tree-border-right" aspectRatio="1 / 1" className="w-28" />
      </div>

      <div className="flex w-full max-w-sm justify-end">
        <Button variant="ghost" onClick={() => router.push("/lists")}>
          new list
        </Button>
      </div>

      <div className="flex flex-col items-center gap-4 text-center">
        <h1 className="font-display text-4xl text-bark">
          {mode === "done" ? "upload your done list" : "upload your to-do list"}
        </h1>
        <p className="text-sm text-bark/60">
          welcome back, <strong>{currentUser.name}</strong>
        </p>
        <div className="flex items-center gap-3">
          <span className={`text-sm ${mode === "done" ? "text-bark" : "text-bark/50"}`}>done</span>
          <Toggle
            checked={mode === "todo"}
            onChange={handleModeChange}
            disabled={isLoading}
          />
          <span className={`text-sm ${mode === "todo" ? "text-bark" : "text-bark/50"}`}>to-do</span>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {!isSuccess ? (
          <motion.div
            key="upload-form"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="w-full max-w-sm"
          >
            <UploadForm
              tags={tags}
              createTag={createTag}
              tagsLoading={tagsLoading}
              createLoading={createLoading}
              tagsError={tagsError}
              onUpload={(file, tagId, completedAt) => {
                if (mode === "done") {
                  upload(file, currentUser.id, tagId, completedAt);
                } else {
                  uploadTodo(
                    file,
                    currentUser.id,
                    currentUser.habitica_user_id ?? "",
                    currentUser.habitica_api_token ?? "",
                    tagId,
                  );
                }
              }}
              isLoading={isLoading}
              error={activeError}
              showDateField={mode === "done"}
              selectedDate={selectedDate}
              onDateChange={setSelectedDate}
            />
            {mode === "todo" && isLoading && (
              <p className="mt-3 text-center text-sm text-bark/60">
                sending to habitica...
              </p>
            )}
          </motion.div>
        ) : mode === "done" ? (
          <motion.div
            key="done-items"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="flex w-full max-w-lg flex-col gap-4"
          >
            <Card className="flex flex-col gap-3">
              {doneItemsState.map((item) => (
                <DoneItemRow
                  key={item.id}
                  id={item.id}
                  text={item.text}
                  tagId={item.habitica_tag}
                  tags={tags}
                  habiticaSend={item.habitica_send}
                  isSending={sendingIds.has(item.id)}
                  sendError={sendErrors[item.id] ?? null}
                  onChange={handleTextChange}
                  onBlur={handleBlur}
                  onTagChange={handleDoneTagChange}
                  onSend={(id) => {
                    const found = doneItemsState.find((i) => i.id === id);
                    if (found) sendItem(found);
                  }}
                />
              ))}

              <AnimatePresence>
                {updateStatus === "saving" && (
                  <motion.p
                    key="saving"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="text-sm text-bark/60"
                  >
                    tucking that change in...
                  </motion.p>
                )}
              </AnimatePresence>

              {updateStatus === "error" && (
                <p className="text-sm text-berry">{updateError?.toLowerCase()}</p>
              )}
            </Card>

            <SendAllButton items={doneItemsState} sendItem={sendItem} />

            {(currentUser.slack_list_webhook || currentUser.slack_summary_webhook) && (
              <SlackSendBlock
                enrichmentStatus={enrichmentStatus}
                enrichedItems={enrichedItems}
                done={done}
                nextText={nextText}
                blockedText={blockedText}
                availableCategories={availableCategories}
                onCategoryChange={handleCategoryChange}
                onDoneChange={handleDoneChange}
                onNextTextChange={handleNextTextChange}
                onBlockedTextChange={handleBlockedTextChange}
                doneAdditions={doneAdditions}
                next={next}
                blocked={blocked}
                onDoneAdditionsChange={handleDoneAdditionsChange}
                onNextChange={handleNextChange}
                onBlockedChange={handleBlockedChange}
                onStartCollecting={startCollecting}
                onTrigger={triggerEnrichment}
                onConfirm={confirmSend}
                onCancel={cancelPreview}
                sendError={enrichmentError}
                disabled={!listId}
              />
            )}

            {listId && (
              <AppendUploadButton
                listId={listId}
                userId={currentUser.id}
                tags={tags}
                createTag={createTag}
                tagsLoading={tagsLoading}
                createLoading={createLoading}
                onAppended={handleItemsAppended}
                disabled={enrichmentStatus === "loading" || enrichmentStatus === "sending"}
                label="add another list"
              />
            )}
          </motion.div>
        ) : (
          <motion.div
            key="todo-items"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="flex w-full max-w-lg flex-col gap-4"
          >
            <Card className="flex flex-col gap-3">
              {todoItemsState.map((item) => (
                <TodoItemRow
                  key={item.habiticaId}
                  habiticaId={item.habiticaId}
                  text={item.text}
                  tagId={item.habiticaTag}
                  tags={tags}
                  isCompleting={completingIds.has(item.habiticaId)}
                  isCompleted={completedTodoIds.has(item.habiticaId)}
                  completeError={completeErrors[item.habiticaId] ?? null}
                  onTagChange={handleTodoTagChange}
                  onComplete={(habiticaId) => {
                    const found = todoItemsState.find((i) => i.habiticaId === habiticaId);
                    if (!found) return;
                    completeItem(
                      {
                        id: found.id,
                        habiticaId: found.habiticaId,
                        text: found.text,
                        habiticaTag: found.habiticaTag,
                        todoListId: found.todoListId,
                      },
                      (id) => setCompletedTodoIds((prev) => new Set(prev).add(id)),
                    );
                  }}
                />
              ))}

              {todoUpdateStatus === "saving" && (
                <p className="text-sm text-bark/60">tucking that change in...</p>
              )}
              {todoUpdateStatus === "error" && (
                <p className="text-sm text-berry">{todoUpdateError?.toLowerCase()}</p>
              )}
            </Card>

            <Button variant="secondary" onClick={handleReset}>
              upload another list
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <DecorativeAsset
        slot="rabbit-peek"
        aspectRatio="4 / 3"
        className="w-40 sm:absolute sm:bottom-4 sm:right-6"
      />
    </main>
  );
}
