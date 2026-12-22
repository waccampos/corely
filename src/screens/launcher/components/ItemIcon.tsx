import type { ReactNode } from "react";
import { AppIcon } from "@/components/AppIcon";
import { cn } from "@/lib/utils";
import type { RowItem } from "./ResultRow";

const SYSTEM_ICONS: Record<string, string> = {
  "system.shutdown": "🔴",
  "system.reboot": "🔄",
  "system.suspend": "💤",
  "system.lock": "🔒",
  "system.volume.0": "🔇",
  "system.volume.10": "🔈",
  "system.volume.20": "🔈",
  "system.volume.30": "🔈",
  "system.volume.40": "🔉",
  "system.volume.50": "🔉",
  "system.volume.60": "🔉",
  "system.volume.70": "🔊",
  "system.volume.80": "🔊",
  "system.volume.90": "🔊",
  "system.volume.100": "🔊",
};

interface ItemIconProps {
  item: RowItem;
  size: number;
  /** "Ícones nos resultados": only affects apps, files and folders. */
  showAppIcon: boolean;
}

export function ItemIcon({ item, size, showAppIcon }: ItemIconProps) {
  const box = (content: ReactNode, className: string, background?: string) => (
    <div
      className={cn("shrink-0 flex items-center justify-center rounded-lg", className)}
      style={{ width: size, height: size, background }}
    >
      {content}
    </div>
  );

  switch (item.type) {
    case "action":
      return box(item.icon, "bg-zinc-200 dark:bg-zinc-800 text-base text-zinc-800 dark:text-zinc-100");
    case "extension":
      return box(item.emoji, "text-lg", item.color + "20");
    case "clipboard":
      return box("📋", "bg-zinc-200 dark:bg-zinc-800 text-sm");
    case "system":
      return box(SYSTEM_ICONS[item.id] ?? "⚙️", "bg-zinc-200 dark:bg-zinc-800 text-sm");
    default:
      return showAppIcon && <AppIcon app={item} size={size} />;
  }
}
