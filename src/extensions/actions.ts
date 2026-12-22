import { invoke } from "@tauri-apps/api/core";
import type { ActionEntry } from "@/hooks/useApps";

/** A titled group of actions, shown above or below the regular results. */
export interface ActionGroup {
  title: string;
  position: "top" | "bottom";
  items: ActionEntry[];
}

export const hideWindow = () => invoke("hide_window");

export async function copyAndHide(text: string) {
  await invoke("write_clipboard", { text });
  await hideWindow();
}

/** Splits "kw some term" into ["kw", "some term", hadSpace]. */
export function splitKeyword(query: string): [string, string, boolean] {
  const q = query.trimStart();
  const idx = q.search(/\s/);
  if (idx < 0) return [q, "", false];
  return [q.slice(0, idx), q.slice(idx + 1).trim(), true];
}
