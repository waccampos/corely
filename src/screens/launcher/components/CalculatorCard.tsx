import type { Ref } from "react";
import { cn } from "@/lib/utils";
import type { CalculatorEntry } from "@/types/launcher";

interface CalculatorCardProps {
  item: CalculatorEntry;
  selected: boolean;
  onHover: () => void;
  onRun: () => void;
  ref?: Ref<HTMLDivElement>;
}

export function CalculatorCard({ item, selected, onHover, onRun, ref }: CalculatorCardProps) {
  return (
    <div
      ref={ref}
      onMouseEnter={onHover}
      onClick={onRun}
      className={cn(
        "mx-3 my-1 flex items-center gap-4 rounded-lg px-4 py-3 cursor-default border transition-all duration-75",
        selected
          ? "bg-[var(--accent-dim)] border-[var(--accent-color)]"
          : "border-zinc-200 dark:border-zinc-800",
      )}
    >
      <div className="flex-1 min-w-0 text-right text-sm text-zinc-500 font-mono truncate">
        {item.expression}
      </div>
      <span className="text-zinc-500">=</span>
      <div className="flex-1 min-w-0 flex items-center gap-3">
        {item.color && (
          <div
            data-testid="calc-swatch"
            className="shrink-0 w-8 h-8 rounded-md border border-zinc-300 dark:border-zinc-700"
            style={{ background: item.color }}
          />
        )}
        <div className="min-w-0">
          <div
            className={cn(
              "font-semibold font-mono break-words",
              item.value.length > 22 ? "text-base" : "text-xl",
              item.kind === "error"
                ? "text-red-500"
                : selected
                  ? "text-[var(--accent-color)]"
                  : "text-zinc-800 dark:text-zinc-100",
            )}
          >
            {item.value}
          </div>
          {item.detail && <div className="text-[11px] text-zinc-500 truncate">{item.detail}</div>}
        </div>
      </div>
      {selected && item.kind !== "error" && (
        <span className="text-[10px] text-zinc-500 shrink-0">↵ copiar</span>
      )}
    </div>
  );
}
