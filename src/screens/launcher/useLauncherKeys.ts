import type { LauncherItem } from "@/types/launcher";

interface Options {
  filtered: LauncherItem[];
  selected: number;
  setSelected: (fn: (s: number) => number) => void;
  openApp: (app: LauncherItem) => void;
}

export function useLauncherKeys({ filtered, selected, setSelected, openApp }: Options) {
  return (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, filtered.length - 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    }
    if (e.key === "Enter") {
      e.preventDefault();
      // A held Enter auto-repeats: only a separate press may run (or confirm
      // "Desligar" / killing a process).
      if (e.repeat || e.nativeEvent.isComposing) return;
      if (filtered[selected]) openApp(filtered[selected]);
    }
  };
}
