import { useState } from "react";
import { KeyHints } from "@/components/KeyHints";
import { useListNavigation } from "@/hooks/useListNavigation";
import { applyWindowAction } from "@/lib/api";
import type { WindowAction } from "@/types/backend";
import { cn } from "@/lib/utils";
import { WINDOW_COMMANDS } from "./lib.windows";

const COLUMNS = 3;

export function WindowsScreen() {
  const [error, setError] = useState<string | null>(null);

  const run = (action: WindowAction) => {
    setError(null);
    applyWindowAction(action).catch((e) => setError(String(e)));
  };

  const nav = useListNavigation({
    items: WINDOW_COMMANDS,
    getId: (c) => c.action,
    cols: COLUMNS,
    onEnter: (c) => run(c.action),
  });

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-1 flex-col overflow-hidden p-4 gap-3">
        <p className="text-xs text-zinc-500">
          Organiza a janela que estava em foco quando você abriu o Corely. No launcher, digite por exemplo
          <code className="mx-1">janela esquerda</code>, <code className="mx-1">maximizar</code> ou
          <code className="mx-1">centralizar</code>. Funciona em sessões X11.
        </p>
        {error && (
          <div role="alert" className="rounded-lg bg-red-500/10 text-red-500 text-xs px-3 py-2">
            {error}
          </div>
        )}
        <div {...nav.homeProps} tabIndex={0} className="grid grid-cols-3 gap-2 overflow-y-auto outline-none">
          {WINDOW_COMMANDS.map((c) => (
            <button
              key={c.action}
              {...nav.rowProps(c)}
              tabIndex={-1}
              onClick={() => run(c.action)}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs hover:bg-[var(--accent-dim)] transition-colors",
                c.action === nav.selectedId
                  ? "border-[var(--accent-color)] bg-[var(--accent-dim)]"
                  : "border-zinc-200 dark:border-zinc-800",
              )}
            >
              <span className="text-lg w-6 text-center">{c.icon}</span>
              <span className="text-zinc-800 dark:text-zinc-100">{c.name}</span>
            </button>
          ))}
        </div>
      </div>
      <KeyHints
        keys={[
          ["↑↓←→", "navegar"],
          ["↵", "aplicar e fechar"],
          ["Esc", "voltar"],
        ]}
      />
    </div>
  );
}
