import { Dropdown } from "@/components/ui/Dropdown";
import { IconButton } from "@/components/ui/IconButton";

interface Tag {
  id: string;
  name: string;
}

interface TodoItemRowProps {
  habiticaId: string;
  text: string;
  tagId: string | null;
  tags: Tag[];
  isCompleting: boolean;
  isCompleted: boolean;
  completeError: string | null;
  onTagChange: (habiticaId: string, tagId: string | null) => void;
  onComplete: (habiticaId: string) => void;
}

export function TodoItemRow({
  habiticaId,
  text,
  tagId,
  tags,
  isCompleting,
  isCompleted,
  completeError,
  onTagChange,
  onComplete,
}: TodoItemRowProps) {
  const tagOptions = [
    { id: "", label: "No tag" },
    ...tags.map((tag) => ({ id: tag.id, label: tag.name })),
  ];

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-bark/15 bg-parchment/60 p-3 transition-colors hover:bg-parchment-dark/30">
      <div className="flex items-center gap-2">
        <IconButton
          onClick={() => onComplete(habiticaId)}
          aria-label={isCompleted ? "completed" : "mark as done"}
          disabled={isCompleting || isCompleted}
        >
          {isCompleting ? (
            <svg
              className="h-3.5 w-3.5 animate-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
            </svg>
          ) : isCompleted ? (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5 text-moss"
              aria-hidden="true"
            >
              <path d="M5 13l4 4L19 7" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
            </svg>
          )}
        </IconButton>

        <span
          className={`flex-1 text-sm text-bark ${isCompleted ? "line-through opacity-50" : ""}`}
        >
          {text}
        </span>

        <div className="w-36">
          <Dropdown
            options={tagOptions}
            value={tagId ?? ""}
            onChange={(selectedId) => onTagChange(habiticaId, selectedId || null)}
            placeholder="no tag"
            disabled={isCompleted}
          />
        </div>
      </div>

      {completeError && (
        <p className="text-xs text-berry">{completeError.toLowerCase()}</p>
      )}
    </div>
  );
}
