import type { Extension } from "@/data";
import type { ExtensionActions } from "@/extensions/useExtensionActions";
import type { AnswerKind, ClipItem } from "@/types/backend";
import type { AnswerEntry, ClipboardEntry, ExtensionEntry, LauncherItem } from "@/types/launcher";
import { fold } from "@/lib/text";
import { clipMatches, rank, scoreText, scoreWithSynonyms } from "./search";

/** Group title for each kind of answer. */
export const ANSWER_GROUP: Record<AnswerKind, string> = {
  math: "Calculadora",
  currency: "Câmbio",
  date: "Data",
  time: "Fuso horário",
  color: "Cor",
  error: "Calculadora",
};

/** Built-in entry so "configurações"/"settings" finds Corely's own settings. */
const SETTINGS_ENTRY: ExtensionEntry = {
  type: "extension",
  id: "corely-settings",
  name: "Configurações do Corely",
  desc: "Tema, atalhos, extensões e preferências",
  emoji: "⚙️",
  color: "#71717a",
  screen: "settings",
  keywords: ["configuracoes", "settings", "preferencias", "preferences", "opcoes", "atalhos", "tema"],
};

/** Apps and system commands matching the folded query `q`, best first. */
export function matchApps(q: string, apps: LauncherItem[]): LauncherItem[] {
  if (!q) return apps;
  const extras = (a: LauncherItem): string[] =>
    a.type === "app" || a.type === "system" ? [...(a.keywords ?? []), a.description ?? ""] : [];
  return rank(
    apps,
    (a) => scoreWithSynonyms(q, a.name, extras(a)),
    (a) => a.name,
  );
}

/** Enabled extensions (plus Corely's settings, when searching). */
export function matchExtensions(q: string, exts: Extension[]): ExtensionEntry[] {
  const all: ExtensionEntry[] = exts
    .filter((e) => e.enabled)
    .map(({ id, name, desc, emoji, color, screen }) => ({
      type: "extension",
      id: String(id),
      name,
      desc,
      emoji,
      color,
      screen,
    }));
  if (!q) return all;
  // Descriptions only count from 3 letters and at word starts, so "tr"
  // doesn't pull "Janelas" in through "cen-tr-alizar".
  const score = (e: ExtensionEntry) =>
    scoreWithSynonyms(q, e.name, [...(e.keywords ?? []), ...(q.length >= 3 ? [e.desc] : [])]);
  return rank([...all, SETTINGS_ENTRY], score, (e) => e.name);
}

/** A few recent copies: 5 when idle, up to 3 matches when searching. */
export function matchClipboard(q: string, history: ClipItem[]): ClipboardEntry[] {
  return history
    .filter((c) => clipMatches(q, c.content))
    .slice(0, q ? 3 : 5)
    .map((c) => ({ type: "clipboard", id: String(c.id), name: c.content, content: c.content }));
}

interface GroupSources {
  /** Folded query. */
  q: string;
  answer: AnswerEntry | null;
  actions: ExtensionActions;
  /** Apps, system commands, files and folders, already ranked. */
  apps: LauncherItem[];
  extensions: ExtensionEntry[];
  clipboard: ClipboardEntry[];
  maxResults: number;
}

/** Results by group title, in display order. */
export function buildGroups({
  q,
  answer,
  actions,
  apps,
  extensions,
  clipboard,
  maxResults,
}: GroupSources): Record<string, LauncherItem[]> {
  const buckets: Record<string, LauncherItem[]> = {};
  apps.forEach((a) => {
    const cat =
      a.type === "app"
        ? "Aplicativos"
        : a.type === "system"
          ? "Sistema"
          : (a as { isDir?: boolean }).isDir
            ? "Pastas"
            : "Arquivos";
    if (!buckets[cat]) buckets[cat] = [];
    buckets[cat].push(a);
  });

  // Ordem de exibição: Aplicativos → Extensões → Sistema/Pastas/Arquivos → Clipboard
  const g: Record<string, LauncherItem[]> = {};
  // "auto" groups (exact keyword hits) yield to apps whose name starts with
  // the query: typing "sig" must still launch Sigil.
  const appClaimsQuery = !!q && (buckets["Aplicativos"] ?? []).some((a) => scoreText(q, a.name) === 0);
  const autoOnTop = appClaimsQuery ? [] : actions.auto;
  const autoBelow = appClaimsQuery ? actions.auto : [];

  // The full name of an extension beats apps that only match a synonym.
  const named = (item: LauncherItem) => fold(item.name) === q;
  const extensionFirst = !!q && extensions.some(named) && !(buckets["Aplicativos"] ?? []).some(named);

  if (answer) g[ANSWER_GROUP[answer.kind]] = [answer];
  if (extensionFirst) g["Extensões"] = extensions.slice(0, maxResults);
  for (const grp of [...actions.top, ...autoOnTop]) g[grp.title] = grp.items.slice(0, maxResults);
  if (buckets["Aplicativos"]) g["Aplicativos"] = buckets["Aplicativos"].slice(0, maxResults);
  if (extensions.length > 0) g["Extensões"] = extensions.slice(0, maxResults);
  for (const cat of ["Sistema", "Pastas", "Arquivos"] as const) {
    if (buckets[cat]) g[cat] = buckets[cat].slice(0, maxResults);
  }
  for (const grp of [...autoBelow, ...actions.bottom]) g[grp.title] = grp.items.slice(0, maxResults);
  // Last: copied text never takes Enter from a command or an action.
  if (clipboard.length > 0) g["Clipboard"] = clipboard.slice(0, maxResults);
  return g;
}
