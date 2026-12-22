import { Kbd } from "@/components/ui/kbd";
import { useState, useEffect, useRef } from "react";
import { resumeShortcuts, suspendShortcuts } from "@/lib/api";
import { captureCombo } from "../lib.settings";

export function ShortcutRow({
  action,
  keys,
  onSave,
}: {
  action: string;
  keys: string[];
  /** Resolves to an error message, or null when saved. */
  onSave: (keys: string[]) => Promise<string | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing) return;
    ref.current?.focus();
    // Global shortcuts would swallow an existing combination: pause them.
    suspendShortcuts().catch(() => {});
    return () => {
      resumeShortcuts().catch(() => {});
    };
  }, [editing]);

  // Capturing is over: the button takes the focus back from the field.
  const button = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing && document.activeElement === document.body) button.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const handleKeyDown = async (e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      setEditing(false);
      setPreview([]);
      return;
    }
    const combo = captureCombo(e);
    if (!combo) {
      // Modifiers held so far: show them while waiting for the key.
      setPreview(captureCombo({ ...e, key: "" })?.filter(Boolean) ?? []);
      return;
    }
    setPreview(combo);
    const problem = await onSave(combo);
    setError(problem);
    setEditing(false);
    setPreview([]);
  };

  return (
    <div className="py-3 border-b border-zinc-200/60 dark:border-zinc-800/60">
      <div className="flex items-center">
        <span className="flex-1 text-sm text-zinc-700 dark:text-zinc-200">{action}</span>
        {editing ? (
          <div
            ref={ref}
            tabIndex={0}
            data-key-capture
            role="textbox"
            aria-label={`Novo atalho para ${action}`}
            onKeyDown={handleKeyDown}
            onBlur={() => {
              setEditing(false);
              setPreview([]);
            }}
            className="flex gap-1 items-center px-2 py-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-dim)] min-w-[80px] outline-none cursor-text"
          >
            {preview.length > 0 ? (
              preview.map((k, i) => <Kbd key={i}>{k}</Kbd>)
            ) : (
              <span className="text-[10px] text-zinc-500 whitespace-nowrap">Pressione a combinação…</span>
            )}
          </div>
        ) : (
          <button
            ref={button}
            onClick={() => {
              setError(null);
              setEditing(true);
            }}
            title="Clique para editar"
            aria-label={`Editar atalho ${action}`}
            className="flex gap-1 hover:opacity-60 transition-opacity"
          >
            {keys.map((k, i) => (
              <Kbd key={i}>{k}</Kbd>
            ))}
          </button>
        )}
      </div>
      {error && (
        <div role="alert" className="text-[11px] text-red-500 mt-1">
          {error}
        </div>
      )}
    </div>
  );
}
