import { invoke } from "@tauri-apps/api/core";

export type WindowAction =
  | "left-half"
  | "right-half"
  | "top-half"
  | "bottom-half"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "maximize"
  | "almost-maximize"
  | "center";

export interface WindowCommand {
  action: WindowAction;
  name: string;
  icon: string;
  /**
   * Folded phrases that name the command in pt and en. Bare directions
   * ("esquerda", "left") are deliberately absent: too generic to take Enter
   * on their own; they still work after "janela …".
   */
  keywords: string[];
}

export const WINDOW_COMMANDS: WindowCommand[] = [
  { action: "left-half", name: "Metade esquerda", icon: "◧", keywords: ["metade esquerda", "left half"] },
  { action: "right-half", name: "Metade direita", icon: "◨", keywords: ["metade direita", "right half"] },
  {
    action: "top-half",
    name: "Metade de cima",
    icon: "⬒",
    keywords: ["metade de cima", "metade superior", "top half"],
  },
  {
    action: "bottom-half",
    name: "Metade de baixo",
    icon: "⬓",
    keywords: ["metade de baixo", "metade inferior", "bottom half"],
  },
  {
    action: "top-left",
    name: "Canto superior esquerdo",
    icon: "◰",
    keywords: ["canto superior esquerdo", "top left"],
  },
  {
    action: "top-right",
    name: "Canto superior direito",
    icon: "◳",
    keywords: ["canto superior direito", "top right"],
  },
  {
    action: "bottom-left",
    name: "Canto inferior esquerdo",
    icon: "◱",
    keywords: ["canto inferior esquerdo", "bottom left"],
  },
  {
    action: "bottom-right",
    name: "Canto inferior direito",
    icon: "◲",
    keywords: ["canto inferior direito", "bottom right"],
  },
  { action: "maximize", name: "Maximizar", icon: "⬜", keywords: ["maximizar", "maximize"] },
  {
    action: "almost-maximize",
    name: "Quase maximizar",
    icon: "▣",
    keywords: ["quase maximizar", "almost maximize"],
  },
  { action: "center", name: "Centralizar", icon: "⊡", keywords: ["centralizar", "center"] },
];

export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

const PREFIXES = ["janela", "window", "win"];

export interface WindowMatch {
  commands: WindowCommand[];
  /** "top" for "janela …", "auto" for an exact keyword, "bottom" for a prefix. */
  position: "top" | "auto" | "bottom";
}

export function matchWindowCommands(query: string): WindowMatch | null {
  const q = fold(query);
  if (!q) return null;
  const [first, ...rest] = q.split(" ");
  if (PREFIXES.includes(first) && (rest.length > 0 || query.endsWith(" "))) {
    const term = rest.join(" ");
    const commands = WINDOW_COMMANDS.filter(
      (c) => !term || fold(c.name).includes(term) || c.keywords.some((k) => k.includes(term)),
    );
    return commands.length ? { commands, position: "top" } : null;
  }
  const exact = WINDOW_COMMANDS.filter((c) => c.keywords.includes(q) || fold(c.name) === q);
  if (exact.length) return { commands: exact, position: "auto" };
  if (q.length < 4) return null;
  const prefix = WINDOW_COMMANDS.filter(
    (c) => fold(c.name).startsWith(q) || c.keywords.some((k) => k.startsWith(q)),
  );
  return prefix.length ? { commands: prefix, position: "bottom" } : null;
}

export const applyWindowAction = (action: WindowAction) => invoke<void>("window_action", { action });
