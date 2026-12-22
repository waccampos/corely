import type { Ref } from "react";
import { ChevronRight } from "@/icons";
import { cn } from "@/lib/utils";
import type { CalculatorEntry, LauncherItem } from "@/types/launcher";
import { ItemIcon } from "./ItemIcon";

export type RowItem = Exclude<LauncherItem, CalculatorEntry>;

function subtitleOf(item: RowItem): string | null {
  if (item.type === "extension") return item.desc;
  if (item.type === "action") return item.subtitle ?? null;
  return "description" in item ? item.description : null;
}

interface ResultRowProps {
  item: RowItem;
  selected: boolean;
  /** Waiting for a second Enter. */
  confirming: boolean;
  compact: boolean;
  showIcons: boolean;
  onHover: () => void;
  onRun: () => void;
  ref?: Ref<HTMLDivElement>;
}

export function ResultRow({
  item,
  selected,
  confirming,
  compact,
  showIcons,
  onHover,
  onRun,
  ref,
}: ResultRowProps) {
  const subtitle = subtitleOf(item);

  return (
    <div
      ref={ref}
      onMouseEnter={onHover}
      onClick={onRun}
      className={cn(
        "flex items-center gap-3 px-4 cursor-default transition-all duration-75 border-l-2",
        compact ? "py-1" : "py-2",
        selected ? "bg-[var(--accent-dim)] border-l-[var(--accent-color)]" : "border-l-transparent",
      )}
    >
      <ItemIcon item={item} size={compact ? 26 : 32} showAppIcon={showIcons} />
      <div className="flex-1 min-w-0">
        <div
          className={cn(
            "text-sm font-medium truncate",
            selected ? "text-[var(--accent-color)]" : "text-zinc-600 dark:text-zinc-100",
          )}
        >
          {item.type === "system" && confirming
            ? `${item.name}? Pressione Enter de novo para confirmar`
            : item.name}
        </div>
        {!compact && subtitle && <div className="text-xs text-zinc-500 truncate mt-0.5">{subtitle}</div>}
      </div>
      {selected && <ChevronRight size={14} className="text-zinc-600 shrink-0" />}
    </div>
  );
}
