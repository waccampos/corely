import { useEffect, useRef } from "react";
import { isTextField } from "@/lib/navigation";
import { Kbd } from "@/components/ui/kbd";

/** Ctrl+Z runs `undo` while something is offered back (`active`). */
export function useUndoKey(active: boolean, undo: () => void) {
  const latest = useRef(undo);
  latest.current = undo;
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
      // Text being edited in a form has its own undo.
      if (e.target instanceof Element && isTextField(e.target) && e.target.closest("form")) return;
      e.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [active]);
}

/** Offers back what was just removed. */
export function UndoBar({ message, onUndo }: { message: string; onUndo: () => void }) {
  useUndoKey(true, onUndo);
  return (
    <div
      role="status"
      className="flex items-center gap-3 px-4 py-1.5 text-xs bg-zinc-100 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 shrink-0"
    >
      <span className="text-zinc-500 truncate flex-1">{message}</span>
      <button onClick={onUndo} className="font-semibold text-[var(--accent-color)] hover:underline">
        Desfazer
      </button>
      <Kbd>Ctrl+Z</Kbd>
    </div>
  );
}
