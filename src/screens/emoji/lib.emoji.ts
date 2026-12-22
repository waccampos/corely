export interface Emoji {
  emoji: string;
  /** Portuguese name, e.g. "coração vermelho". */
  label: string;
  /** English name, e.g. "red heart". */
  labelEn: string;
  /** Folded (lowercase, no accents) search terms in both languages. */
  terms: string[];
  /** Folded names in Portuguese and English: matches here rank highest. */
  names: string[];
  order: number;
}

/** Shape of an emojibase "compact" entry (only the fields we use). */
export interface CompactEmoji {
  hexcode: string;
  label: string;
  unicode: string;
  group?: number;
  order?: number;
  tags?: string[];
}

/** emojibase group 2 holds skin-tone/hair components, not standalone emoji. */
const COMPONENT_GROUP = 2;

export const RECENT_KEY = "corely-emoji-recent";
export const MAX_RECENT = 24;

export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/** Joins the Portuguese and English datasets by hexcode. */
export function buildIndex(pt: CompactEmoji[], en: CompactEmoji[]): Emoji[] {
  const english = new Map(en.map((e) => [e.hexcode, e]));
  return pt
    .filter((e) => e.group !== undefined && e.group !== COMPONENT_GROUP && e.order !== undefined)
    .map((e) => {
      const eng = english.get(e.hexcode);
      const terms = [e.label, ...(e.tags ?? []), eng?.label ?? "", ...(eng?.tags ?? [])]
        .filter(Boolean)
        .map(fold);
      return {
        emoji: e.unicode,
        label: e.label,
        labelEn: eng?.label ?? e.label,
        terms: Array.from(new Set(terms)),
        names: Array.from(new Set([fold(e.label), fold(eng?.label ?? e.label)])),
        order: e.order!,
      };
    })
    .sort((a, b) => a.order - b.order);
}

let cache: Promise<Emoji[]> | null = null;

/** Loads the datasets on first use; they are split into their own chunk. */
export function loadEmojis(): Promise<Emoji[]> {
  cache ??= Promise.all([import("emojibase-data/pt/compact.json"), import("emojibase-data/en/compact.json")])
    .then(([pt, en]) => buildIndex(pt.default as CompactEmoji[], en.default as CompactEmoji[]))
    .catch((e) => {
      cache = null; // allow a retry
      throw e;
    });
  return cache;
}

/**
 * The most used emoji win ties, so "coração" gives ❤️ before 💘 and
 * "heart" gives ❤️ before 🥰.
 */
const POPULAR = [
  "❤️",
  "😂",
  "👍",
  "😍",
  "😊",
  "🙏",
  "😭",
  "🔥",
  "🥰",
  "😘",
  "😁",
  "👏",
  "🎉",
  "😅",
  "🤔",
  "😢",
  "😎",
  "🙌",
  "💪",
  "✨",
  "👀",
  "💯",
  "✅",
  "🤣",
  "😉",
  "🥺",
  "🙂",
  "😡",
  "👋",
  "🇧🇷",
];
const popularity = new Map(POPULAR.map((e, i) => [e, i]));

/**
 * Ranks by: exact name (pt or en), a name (or a word of it) starting with
 * the query, exact tag, tag prefix, then substring anywhere.
 * Every query word must match. Ties: popular emoji first, then dataset order.
 */
export function searchEmojis(list: Emoji[], query: string, limit: number): Emoji[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return list.slice(0, limit);
  const full = words.join(" ");

  const score = (e: Emoji): number => {
    if (e.names.includes(full)) return 0;
    if (!words.every((w) => e.terms.some((t) => t.includes(w)))) return -1;
    // Name prefix and name-word prefix tie, so popularity decides: "heart"
    // finds "red heart" (❤️) before "heart with arrow" (💘).
    if (e.names.some((n) => n.startsWith(full) || n.split(" ").some((part) => part.startsWith(full))))
      return 1;
    if (e.terms.includes(full)) return 2;
    if (e.terms.some((t) => t.startsWith(full))) return 3;
    return 4;
  };
  const pop = (e: Emoji) => popularity.get(e.emoji) ?? POPULAR.length;

  return list
    .map((e) => [e, score(e)] as const)
    .filter(([, s]) => s >= 0)
    .sort((a, b) => a[1] - b[1] || pop(a[0]) - pop(b[0]) || a[0].order - b[0].order)
    .slice(0, limit)
    .map(([e]) => e);
}

/** Most-recent-first list of emoji characters, deduplicated and capped. */
export function pushRecent(recent: string[], emoji: string): string[] {
  return [emoji, ...recent.filter((e) => e !== emoji)].slice(0, MAX_RECENT);
}
