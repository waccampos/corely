/** Lowercase, no accents, single spaces. */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Portuguese ↔ English words people type for common apps and actions. A
 * query that names a key (or a prefix of it, 4+ letters) also searches the
 * mapped terms, so "calculadora" finds "Calculator" on an English system.
 */
const SYNONYMS: Record<string, string[]> = {
  calculadora: ["calculator", "calc"],
  calculator: ["calculadora"],
  configuracoes: ["settings", "preferences", "preferencias"],
  configuracao: ["settings", "preferences"],
  ajustes: ["settings", "preferences"],
  settings: ["configuracoes"],
  navegador: ["browser", "web browser", "firefox", "chrome"],
  arquivos: ["files", "file manager", "nautilus"],
  "gerenciador de arquivos": ["files", "file manager"],
  "editor de texto": ["text editor", "gedit"],
  terminal: ["console", "shell"],
  musica: ["music"],
  fotos: ["photos", "image viewer"],
  imagens: ["image viewer", "photos"],
  videos: ["video player", "videos"],
  calendario: ["calendar"],
  relogio: ["clock"],
  loja: ["software", "store"],
  "captura de tela": ["screenshot"],
  desligar: ["shutdown", "power off"],
  reiniciar: ["reboot", "restart"],
  bloquear: ["lock"],
};

/** The query plus synonym expansions (folded). */
export function expandQuery(q: string): string[] {
  const out = [q];
  if (q.length < 4) return out;
  for (const [key, terms] of Object.entries(SYNONYMS)) {
    if (key === q || key.startsWith(q)) out.push(...terms);
  }
  return out;
}

const words = (s: string) => s.split(/[\s\-_./()·,:]+/).filter(Boolean);

/**
 * Lower is better; null = no match.
 * 0 name starts with the query · 1 a word of the name starts with it ·
 * 2 every query word starts a word of the name ("volume 100") ·
 * 3 an extra term (keyword, description, synonym) starts with it ·
 * 4 the name contains it (3+ letters).
 */
export function scoreText(q: string, name: string, extras: string[] = []): number | null {
  if (!q) return 0;
  const n = fold(name);
  if (n.startsWith(q)) return 0;
  const nameWords = words(n);
  if (nameWords.some((w) => w.startsWith(q))) return 1;
  const qWords = words(q);
  if (qWords.length > 1 && qWords.every((qw) => nameWords.some((w) => w.startsWith(qw)))) return 2;
  if (q.length >= 2) {
    for (const extra of extras) {
      const e = fold(extra);
      if (e.startsWith(q) || words(e).some((w) => w.startsWith(q))) return 3;
      if (qWords.length > 1 && qWords.every((qw) => words(e).some((w) => w.startsWith(qw)))) return 3;
    }
  }
  if (q.length >= 3 && n.includes(q)) return 4;
  return null;
}

/** Best score over the query and its synonyms (synonym hits count as 3). */
export function scoreWithSynonyms(q: string, name: string, extras: string[] = []): number | null {
  let best = scoreText(q, name, extras);
  for (const alt of expandQuery(q).slice(1)) {
    const s = scoreText(alt, name, extras);
    // Synonyms must start a word: "bloquear" → "lock" must not match "C-lock-s".
    if (s !== null && s < 4) best = Math.min(best ?? 99, Math.max(s, 3));
  }
  return best;
}

/** Sorts matches by score, then name; drops non-matches. */
export function rank<T>(items: T[], score: (item: T) => number | null, name: (item: T) => string): T[] {
  return items
    .map((item) => [item, score(item)] as const)
    .filter((pair): pair is readonly [T, number] => pair[1] !== null)
    .sort((a, b) => a[1] - b[1] || name(a[0]).localeCompare(name(b[0])))
    .map(([item]) => item);
}

/**
 * Clipboard entries only match at the start of the text or of a word near
 * the beginning, so a long copied text doesn't hijack ordinary searches.
 */
export function clipMatches(q: string, content: string): boolean {
  if (!q) return true;
  const head = fold(content.slice(0, 200));
  if (head.startsWith(q)) return true;
  return q.length >= 3 && words(head).some((w) => w.startsWith(q));
}
