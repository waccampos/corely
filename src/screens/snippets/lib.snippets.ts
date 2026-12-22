export interface Snippet {
  id: string;
  /** Typed in the launcher to find it: "sig". */
  keyword: string;
  name: string;
  /** Text with optional placeholders like {data} or {clipboard}. */
  content: string;
}

import { hasStringFields } from "@/hooks/useStoredList";

export const SNIPPETS_KEY = "corely-snippets";

export const DEFAULT_SNIPPETS: Snippet[] = [
  { id: "today", keyword: "data", name: "Data de hoje", content: "{data}" },
  { id: "uuid", keyword: "uuid", name: "UUID novo", content: "{uuid}" },
  {
    id: "signature",
    keyword: "sig",
    name: "Assinatura de e-mail",
    content: "Atenciosamente,\n\nSeu Nome\nEnviado em {data}",
  },
];

export interface PlaceholderInfo {
  token: string;
  description: string;
}

/** Shown in the editor; English aliases ({date}, {time}…) also work. */
export const PLACEHOLDERS: PlaceholderInfo[] = [
  { token: "{data}", description: "Data de hoje (dd/mm/aaaa)" },
  { token: "{hora}", description: "Hora atual (14:05)" },
  { token: "{datahora}", description: "Data e hora (dd/mm/aaaa hh:mm)" },
  { token: "{iso}", description: "Data ISO (2026-12-21)" },
  { token: "{diasemana}", description: "Dia da semana (segunda-feira)" },
  { token: "{clipboard}", description: "Conteúdo atual do clipboard" },
  { token: "{uuid}", description: "UUID v4 aleatório" },
];

export interface ExpandContext {
  now: Date;
  clipboard: string;
  uuid: () => string;
}

const WEEKDAYS = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
];
const pad = (n: number) => String(n).padStart(2, "0");

export const usesClipboard = (content: string) => /\{clipboard\}/i.test(content);

/** Replaces known placeholders; unknown ones like {foo} stay as typed. */
export function expandSnippet(content: string, ctx: ExpandContext): string {
  const d = ctx.now;
  const date = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // No prototype: "{constructor}" or "{toString}" must not hit Object.prototype.
  const values: Record<string, () => string> = Object.assign(Object.create(null), {
    data: () => date,
    date: () => date,
    hora: () => time,
    time: () => time,
    datahora: () => `${date} ${time}`,
    datetime: () => `${date} ${time}`,
    iso: () => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    diasemana: () => WEEKDAYS[d.getDay()],
    weekday: () => WEEKDAYS[d.getDay()],
    clipboard: () => ctx.clipboard,
    uuid: () => ctx.uuid(),
  });
  return content.replace(/\{([a-z]+)\}/gi, (whole, name: string) => {
    const fn = values[name.toLowerCase()];
    return fn ? fn() : whole;
  });
}

export function normalizeKeyword(keyword: string): string {
  return keyword.trim().toLowerCase().replace(/\s+/g, "");
}

export function sanitizeSnippet(raw: unknown): Snippet | null {
  if (!hasStringFields(raw, ["id", "keyword", "name", "content"])) return null;
  const keyword = normalizeKeyword(raw.keyword);
  if (!keyword || !raw.name.trim()) return null;
  return { id: raw.id, keyword, name: raw.name, content: raw.content };
}

export function validateSnippet(
  draft: Omit<Snippet, "id">,
  existing: Snippet[],
  editingId?: string,
): string | null {
  const keyword = normalizeKeyword(draft.keyword);
  if (!draft.name.trim()) return "Informe um nome.";
  if (!keyword) return "Informe uma palavra-chave.";
  if (!draft.content.trim()) return "O conteúdo não pode ficar vazio.";
  if (existing.some((s) => s.keyword === keyword && s.id !== editingId)) {
    return `A palavra-chave "${keyword}" já existe.`;
  }
  return null;
}

/** Exact keyword first, then keyword prefix, then name/content matches. */
export function searchSnippets(snippets: Snippet[], query: string): Snippet[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const score = (s: Snippet): number => {
    if (s.keyword === q) return 0;
    if (s.keyword.startsWith(q)) return 1;
    if (q.length >= 2 && s.name.toLowerCase().includes(q)) return 2;
    // Search the visible text, not placeholder names: "data" shouldn't match "{data}".
    if (
      q.length >= 3 &&
      s.content
        .replace(/\{[a-z]+\}/gi, " ")
        .toLowerCase()
        .includes(q)
    )
      return 3;
    return -1;
  };
  return snippets
    .map((s) => [s, score(s)] as const)
    .filter(([, sc]) => sc >= 0)
    .sort((a, b) => a[1] - b[1])
    .map(([s]) => s);
}

export function preview(content: string, max = 80): string {
  const flat = content.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
