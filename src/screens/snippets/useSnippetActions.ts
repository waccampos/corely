import { useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ActionEntry } from "@/hooks/useApps";
import { useStoredList } from "@/hooks/useStoredList";
import type { ActionGroup } from "@/extensions/actions";
import { copyAndHide } from "@/extensions/actions";
import type { Snippet } from "./lib.snippets";
import {
  DEFAULT_SNIPPETS,
  SNIPPETS_KEY,
  expandSnippet,
  preview,
  sanitizeSnippet,
  searchSnippets,
  usesClipboard,
} from "./lib.snippets";

/** RFC 4122 v4; falls back to getRandomValues on older WebKitGTK. */
export function uuidV4(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Expands placeholders, reading the clipboard only when the text needs it. */
export async function renderSnippet(snippet: Pick<Snippet, "content">): Promise<string> {
  const clipboard = usesClipboard(snippet.content)
    ? await invoke<string>("read_clipboard").catch((e) => {
        console.warn("[snippets] could not read the clipboard:", e);
        return "";
      })
    : "";
  return expandSnippet(snippet.content, { now: new Date(), clipboard: clipboard ?? "", uuid: uuidV4 });
}

export function useSnippets() {
  return useStoredList<Snippet>(SNIPPETS_KEY, DEFAULT_SNIPPETS, sanitizeSnippet);
}

export function useSnippetActions(query: string): ActionGroup[] {
  const [snippets] = useSnippets();

  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const toItem = (s: Snippet): ActionEntry => ({
      type: "action",
      id: `snippet:${s.id}`,
      icon: "✂️",
      name: s.name,
      subtitle: `${s.keyword} · ${preview(s.content)}`,
      run: async () => copyAndHide(await renderSnippet(s)),
    });
    // Only the exact keyword hit may go on top ("auto": it still yields to an
    // app starting with the query); everything else is a suggestion below.
    const found = searchSnippets(snippets, q);
    const exact = found.filter((s) => s.keyword === q);
    const rest = found.filter((s) => s.keyword !== q);
    return [
      { title: "Snippet", position: "auto", items: exact.map(toItem) },
      { title: "Snippets", position: "bottom", items: rest.map(toItem) },
    ];
  }, [query, snippets]);
}
