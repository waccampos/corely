import type { ComponentProps } from "react";
import { Search, X } from "@/icons";

interface SearchBarProps extends Omit<ComponentProps<"input">, "value" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
}

/** Full-width search row at the top of a screen; children go on the right. */
export function SearchBar({ value, onValueChange, children, ...props }: SearchBarProps) {
  return (
    <div className="flex items-center gap-3 px-4 h-14 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
      <Search size={15} className="text-zinc-500 shrink-0" />
      <input
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className="flex-1 bg-transparent text-sm text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-500 outline-none caret-[var(--accent-color)]"
        {...props}
      />
      {value && (
        <button
          // Esc and the text itself already do this from the keyboard.
          tabIndex={-1}
          aria-label="Limpar busca"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            onValueChange("");
            e.currentTarget.parentElement?.querySelector("input")?.focus();
          }}
          className="text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          <X size={14} />
        </button>
      )}
      {children}
    </div>
  );
}
