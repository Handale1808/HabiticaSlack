import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { fileToBase64, stripMarkdownFences } from "@/lib/uploadUtils";

type UploadStatus = "idle" | "loading" | "success" | "error";

interface TodoItem {
  id: string;
  text: string;
  habitica_tag: string | null;
  habitica_id: string;
  todo_list_id: string;
}

interface UseTodoUploadReturn {
  upload: (
    file: File,
    userId: string,
    habiticaUserId: string,
    habiticaApiToken: string,
    habiticaTagId?: string | null,
  ) => Promise<void>;
  reset: () => void;
  status: UploadStatus;
  todoItems: TodoItem[];
  todoListId: string | null;
  errorMessage: string | null;
}

export function useTodoUpload(): UseTodoUploadReturn {
  const [status, setStatus] = useState<UploadStatus>("idle");
  const [todoItems, setTodoItems] = useState<TodoItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [todoListId, setTodoListId] = useState<string | null>(null);

  const upload = async (
    file: File,
    userId: string,
    habiticaUserId: string,
    habiticaApiToken: string,
    habiticaTagId: string | null = null,
  ) => {
    setStatus("loading");
    setTodoItems([]);
    setErrorMessage(null);

    try {
      const { base64, mimeType } = await fileToBase64(file);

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
                text: 'Transcribe this handwritten to-do list as JSON. Return only: { "tasks": [ { "text": "..." } ] }',
              },
              { type: "image_url", image_url: { url: upload.image_url } },
            ],
          },
          {
            role: "assistant",
            content: JSON.stringify({ tasks: [{ text: "example task" }] }),
          },
        ];
      });

      const openRouterResponse = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.NEXT_PUBLIC_OPENROUTER_API_KEY}`,
        },
        body: JSON.stringify({
          model: "anthropic/claude-haiku-4-5",
          messages: [
            ...exampleMessages,
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: 'You are analysing a handwritten to-do list.\nReturn JSON.\n{\n  "tasks": [\n    {\n      "text": "Buy groceries"\n    }\n  ]\n}\nOnly return valid JSON.',
                },
                {
                  type: "image_url",
                  image_url: { url: `data:${mimeType};base64,${base64}` },
                },
              ],
            },
          ],
        }),
      });

      if (!openRouterResponse.ok) {
        const errText = await openRouterResponse.text();
        throw new Error(`OpenRouter error: ${openRouterResponse.status} — ${errText}`);
      }

      const rawAiResponse = await openRouterResponse.json();

      const storagePath = `${userId}/${Date.now()}-${file.name}`;
      const { error: storageError } = await supabase.storage
        .from("uploads")
        .upload(storagePath, file, { contentType: file.type });

      if (storageError) throw new Error(`Storage error: ${storageError.message}`);

      const { data: signedUrlData, error: signedUrlError } = await supabase.storage
        .from("uploads")
        .createSignedUrl(storagePath, 60 * 60 * 24 * 365);

      if (signedUrlError) throw new Error(`Signed URL error: ${signedUrlError.message}`);

      const { data: uploadData, error: dbError } = await supabase
        .from("Uploads")
        .insert({ user_id: userId, image_url: signedUrlData.signedUrl, ai_response: rawAiResponse })
        .select("id")
        .single();

      if (dbError || !uploadData) {
        throw new Error(`Database error: ${dbError?.message ?? "No data returned from Uploads insert"}`);
      }

      const rawContent: string = rawAiResponse.choices[0].message.content;
      const cleaned = stripMarkdownFences(rawContent);

      let tasks: Array<{ text: string }>;
      try {
        const parsed = JSON.parse(cleaned);
        tasks = parsed.tasks;
      } catch {
        throw new Error("Failed to parse AI response JSON");
      }

      const { data: todoListData, error: todoListError } = await supabase
        .from("TodoLists")
        .insert({ upload_id: uploadData.id, user_id: userId })
        .select("id")
        .single();

      if (todoListError || !todoListData) {
        throw new Error(`TodoLists insert error: ${todoListError?.message ?? "No data returned"}`);
      }

      setTodoListId(todoListData.id);

      const headers = {
        "Content-Type": "application/json",
        "x-api-user": habiticaUserId,
        "x-api-key": habiticaApiToken,
        "x-client": `${habiticaUserId}-habiticaslack`,
      };

      const createdTasks: Array<{ text: string; habiticaId: string }> = [];

      for (const task of tasks) {
        const response = await fetch("https://habitica.com/api/v3/tasks/user", {
          method: "POST",
          headers,
          body: JSON.stringify({
            type: "todo",
            text: task.text,
            tags: habiticaTagId ? [habiticaTagId] : [],
          }),
        });

        if (response.status === 429) {
          throw new Error("Habitica rate limit reached. Please wait a minute before trying again.");
        }
        if (!response.ok) {
          throw new Error(`Habitica error: ${response.status}`);
        }

        const json = await response.json();
        createdTasks.push({ text: task.text, habiticaId: json.data.id });
      }

      const todoItemRows = createdTasks.map((t) => ({
        todo_list_id: todoListData.id,
        user_id: userId,
        text: t.text,
        habitica_id: t.habiticaId,
        habitica_tag: habiticaTagId,
      }));

      const { data: insertedItems, error: insertError } = await supabase
        .from("TodoItems")
        .insert(todoItemRows)
        .select("id, text, habitica_tag, habitica_id, todo_list_id");

      if (insertError || !insertedItems) {
        throw new Error(`TodoItems insert error: ${insertError?.message ?? "No data returned"}`);
      }

      setTodoItems(insertedItems as TodoItem[]);
      setStatus("success");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "An unexpected error occurred");
      setStatus("error");
    }
  };

  const reset = () => {
    setStatus("idle");
    setTodoItems([]);
    setErrorMessage(null);
    setTodoListId(null);
  };

  return { upload, reset, status, todoItems, todoListId, errorMessage };
}
