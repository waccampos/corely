import { useEffect, useMemo, useState } from "react";
import type { ActionEntry } from "@/types/launcher";
import type { ActionGroup } from "@/extensions/actions";
import { copyAndHide, splitKeyword } from "@/extensions/actions";
import type { Emoji } from "./lib.emoji";
import { RECENT_KEY, loadEmojis, pushRecent, searchEmojis } from "./lib.emoji";

const LAUNCHER_LIMIT = 8;

export interface EmojiQuery {
  term: string;
  /** ":fogo" is a shorthand that may clash with ":sig"-style snippet keywords. */
  shorthand: boolean;
}

/**
 * "emoji coração" or ":coração" → "coração"; anything else → null.
 * Emoticons like ":)" or ":D " are not emoji searches.
 */
export function parseEmojiQuery(query: string): EmojiQuery | null {
  const q = query.trimStart();
  if (/^:[\p{L}\p{N}]/u.test(q) && !/^:[a-z]$/i.test(q.trimEnd()))
    return { term: q.slice(1).trim(), shorthand: true };
  const [word, term, hadSpace] = splitKeyword(q);
  return hadSpace && word.toLowerCase() === "emoji" ? { term, shorthand: false } : null;
}

export function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((e): e is string => typeof e === "string") : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(emoji: string) {
  localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(loadRecent(), emoji)));
}

export async function copyEmoji(emoji: string) {
  rememberEmoji(emoji);
  await copyAndHide(emoji);
}

/** Loads the dataset lazily, the first time `active` becomes true. */
export function useEmojiIndex(active: boolean) {
  const [list, setList] = useState<Emoji[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active || list) return;
    let alive = true;
    setFailed(false); // retrying: loadEmojis() forgets a failed attempt
    loadEmojis()
      .then((l) => {
        if (alive) {
          setList(l);
          setFailed(false);
        }
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [active, list]);
  return { list, failed };
}

/** Recent emoji first, then the rest, without duplicates. */
export function withRecentFirst(list: Emoji[], recent: string[]): Emoji[] {
  const byChar = new Map(list.map((e) => [e.emoji, e]));
  const first = recent.map((r) => byChar.get(r)).filter((e): e is Emoji => !!e);
  const seen = new Set(first.map((e) => e.emoji));
  return [...first, ...list.filter((e) => !seen.has(e.emoji))];
}

export function useEmojiActions(query: string, enabled = true): ActionGroup[] {
  const parsed = enabled ? parseEmojiQuery(query) : null;
  const term = parsed?.term ?? null;
  const shorthand = parsed?.shorthand ?? false;
  const { list, failed } = useEmojiIndex(term !== null);

  return useMemo(() => {
    if (term === null) return [];
    const info = (id: string, icon: string, name: string): ActionEntry => ({
      type: "action",
      id,
      icon,
      name,
      run: () => {},
    });
    let items: ActionEntry[];
    if (list) {
      const found = term
        ? searchEmojis(list, term, LAUNCHER_LIMIT)
        : withRecentFirst(list, loadRecent()).slice(0, LAUNCHER_LIMIT);
      items = found.length
        ? found.map((e) => ({
            type: "action" as const,
            id: `emoji:${e.emoji}`,
            icon: e.emoji,
            name: e.label,
            subtitle: e.labelEn,
            run: () => copyEmoji(e.emoji),
          }))
        : [info("emoji:none", "🔍", `Nenhum emoji para "${term}"`)];
    } else if (failed) {
      items = [info("emoji:error", "⚠️", "Não foi possível carregar os emojis")];
    } else {
      items = [info("emoji:loading", "⏳", "Carregando emojis…")];
    }
    // "emoji …" is an explicit command. ":…" is "auto" and listed after
    // snippets, so a snippet whose keyword is exactly ":sol" keeps Enter.
    return [{ title: "Emoji", position: shorthand ? "auto" : "top", items }];
  }, [term, shorthand, list, failed]);
}
