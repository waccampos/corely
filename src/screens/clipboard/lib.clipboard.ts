import type { ItemType } from "@/types/backend";

export const TYPE_STYLES: Record<ItemType, string> = {
  code: "text-[var(--accent-color)] bg-[var(--accent-dim)]",
  url: "text-blue-400 bg-blue-400/10",
  text: "text-zinc-400 bg-zinc-700/50",
};

export function relativeTime(timestamp: number): string {
  const seconds = Math.floor(Date.now() / 1000) - timestamp;
  if (seconds < 60) return "agora";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
