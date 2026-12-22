export interface Quicklink {
  id: string;
  /** Typed before the search term: "g gatos". */
  keyword: string;
  name: string;
  /** URL with an optional `{query}` placeholder. */
  url: string;
}

import { hasStringFields } from "@/hooks/useStoredList";

export const QUICKLINKS_KEY = "corely-quicklinks";

export const DEFAULT_QUICKLINKS: Quicklink[] = [
  { id: "google",    keyword: "g",      name: "Google",          url: "https://www.google.com/search?q={query}" },
  { id: "ddg",       keyword: "ddg",    name: "DuckDuckGo",      url: "https://duckduckgo.com/?q={query}" },
  { id: "youtube",   keyword: "yt",     name: "YouTube",         url: "https://www.youtube.com/results?search_query={query}" },
  { id: "github",    keyword: "gh",     name: "GitHub",          url: "https://github.com/search?q={query}" },
  { id: "wikipedia", keyword: "wiki",   name: "Wikipédia",       url: "https://pt.wikipedia.org/w/index.php?search={query}" },
  { id: "maps",      keyword: "maps",   name: "Google Maps",     url: "https://www.google.com/maps/search/{query}" },
  { id: "translate", keyword: "tr",     name: "Google Tradutor", url: "https://translate.google.com/?sl=auto&tl=pt&text={query}" },
  { id: "npm",       keyword: "npm",    name: "npm",             url: "https://www.npmjs.com/search?q={query}" },
  { id: "crates",    keyword: "crates", name: "crates.io",       url: "https://crates.io/search?q={query}" },
  { id: "mdn",       keyword: "mdn",    name: "MDN",             url: "https://developer.mozilla.org/pt-BR/search?q={query}" },
];

const PLACEHOLDER = /\{query\}/g;

export const hasPlaceholder = (url: string) => url.includes("{query}");

/**
 * Fills `{query}`; with no term, opens the site itself. Returns "" when there
 * is no sensible site to open (e.g. `https://{query}.example.com` with no term).
 */
export function buildUrl(link: Quicklink, term: string): string {
  if (term) return link.url.replace(PLACEHOLDER, encodeURIComponent(term));
  if (!hasPlaceholder(link.url)) return link.url;
  try {
    const u = new URL(link.url.replace(PLACEHOLDER, ""));
    return u.hostname && !u.hostname.startsWith(".") ? u.origin : "";
  } catch {
    return "";
  }
}

export function normalizeKeyword(keyword: string): string {
  return keyword.trim().toLowerCase().replace(/\s+/g, "");
}

export function sanitizeQuicklink(raw: unknown): Quicklink | null {
  if (!hasStringFields(raw, ["id", "keyword", "name", "url"])) return null;
  const keyword = normalizeKeyword(raw.keyword);
  if (!keyword || !raw.name.trim()) return null;
  return { id: raw.id, keyword, name: raw.name, url: raw.url };
}

export function isValidUrl(url: string): boolean {
  try {
    const u = new URL(url.replace(PLACEHOLDER, "x"));
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Validation for the add form; returns an error message or null. */
export function validateQuicklink(draft: Omit<Quicklink, "id">, existing: Quicklink[]): string | null {
  const keyword = normalizeKeyword(draft.keyword);
  if (!keyword) return "Informe uma palavra-chave.";
  if (!draft.name.trim()) return "Informe um nome.";
  if (!isValidUrl(draft.url.trim())) return "A URL precisa começar com http:// ou https://.";
  if (existing.some((l) => l.keyword === keyword)) return `A palavra-chave "${keyword}" já existe.`;
  return null;
}

export interface QuicklinkMatch {
  link: Quicklink;
  term: string;
  url: string;
}

/**
 * "g gatos" → search Google for "gatos"; "gh" → open GitHub; "you" → suggest
 * YouTube by name. Only links whose keyword is typed exactly get a term.
 */
export function matchQuicklinks(links: Quicklink[], keyword: string, term: string, hadSpace: boolean): QuicklinkMatch[] {
  const kw = keyword.toLowerCase();
  if (!kw) return [];
  const exact = links.filter((l) => l.keyword === kw);
  const matches = hadSpace
    ? exact.map((link) => ({ link, term, url: buildUrl(link, term) }))
    : [
        ...exact,
        ...links.filter(
          (l) => l.keyword !== kw && (l.keyword.startsWith(kw) || (kw.length >= 2 && l.name.toLowerCase().includes(kw)))
        ),
      ].map((link) => ({ link, term: "", url: buildUrl(link, "") }));
  return matches.filter((m) => isValidUrl(m.url));
}

/** The link used for the "Buscar na web" fallback at the bottom. */
export function fallbackLink(links: Quicklink[]): Quicklink | undefined {
  return links.find((l) => l.keyword === "g" && hasPlaceholder(l.url)) ?? links.find((l) => hasPlaceholder(l.url));
}
