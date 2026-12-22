/** Display tokens for keys whose `KeyboardEvent.key` isn't a single char. */
export const KEY_DISPLAY: Record<string, string> = {
  " ": "Espaço",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "↵",
  Escape: "Esc",
  Tab: "⇥",
  Backspace: "⌫",
  Delete: "⌦",
};

/** Keyboard event → display tokens (⌃ ⌥ ⇧ ⌘ + key); null for modifiers alone. */
export function captureCombo(
  e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "key">,
): string[] | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("⌃");
  if (e.altKey) mods.push("⌥");
  if (e.shiftKey) mods.push("⇧");
  if (e.metaKey) mods.push("⌘");
  if (["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(e.key)) return null;
  const k = KEY_DISPLAY[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  return [...mods, k];
}

/** Keys used inside the launcher: shown for reference, not editable. */
export const IN_APP_KEYS: { action: string; keys: string[] }[] = [
  { action: "Próximo / anterior resultado", keys: ["↓", "↑"] },
  { action: "Executar o selecionado", keys: ["↵"] },
  { action: "Limpar busca / voltar / fechar", keys: ["Esc"] },
];
