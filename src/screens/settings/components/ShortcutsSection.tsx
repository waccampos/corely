import { SectionLabel } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { useShortcuts } from "@/hooks/useShortcuts";
import { RotateCcw } from "@/icons";
import { IN_APP_KEYS } from "../lib.settings";
import { ShortcutRow } from "./ShortcutRow";

export function ShortcutsSection() {
  const { shortcuts, updateShortcut, resetShortcuts } = useShortcuts();

  return (
    <div>
      <SectionLabel className="text-zinc-600 mb-1">Globais (funcionam em qualquer app)</SectionLabel>
      {shortcuts.map((item, i) => (
        <ShortcutRow
          key={i}
          action={item.action}
          keys={item.keys}
          onSave={(keys) => updateShortcut(i, keys)}
        />
      ))}
      <SectionLabel className="text-zinc-600 mt-5 mb-1">No launcher (fixos)</SectionLabel>
      {IN_APP_KEYS.map((item) => (
        <div
          key={item.action}
          className="flex items-center py-3 border-b border-zinc-200/60 dark:border-zinc-800/60"
        >
          <span className="flex-1 text-sm text-zinc-500">{item.action}</span>
          <div className="flex gap-1">
            {item.keys.map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </div>
        </div>
      ))}
      <div className="pt-4">
        <button
          onClick={resetShortcuts}
          className="flex items-center gap-2 h-7 px-3 rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 text-xs transition-colors"
        >
          <RotateCcw size={11} /> Restaurar padrões
        </button>
      </div>
    </div>
  );
}
