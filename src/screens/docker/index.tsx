import { useState } from "react";
import { KeyHints } from "@/components/KeyHints";
import type { Container, ContainerAction } from "@/types/backend";
import { GhostButton, SearchField } from "@/components/ui/field";
import { RotateCcw } from "@/icons";
import { isKeyboardClick, useConfirm } from "@/hooks/useConfirm";
import { useListNavigation } from "@/hooks/useListNavigation";
import { rowClass } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { LogsView } from "./components/LogsView";
import { filterContainers, mainAction, stateLabel } from "./lib.docker";
import { useContainers } from "./useContainers";

const ENTER_LABEL: Record<string, string> = {
  restart: "reiniciar",
  stop: "parar",
  start: "iniciar",
  unpause: "retomar",
};
const enterLabel = (action: string | null) => ENTER_LABEL[action ?? ""] ?? "abrir logs";

export function DockerScreen() {
  const { containers, error, busy, reload, act } = useContainers(true);
  const [filter, setFilter] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [logsOf, setLogsOf] = useState<Container | null>(null);

  const run = (c: Container, action: ContainerAction, label: string) => {
    setActionError(null);
    act(c, action, label).catch((e: Error) => setActionError(e.message));
  };

  const list = filterContainers(containers ?? [], filter);
  const message = error ?? actionError;

  const nav = useListNavigation({
    items: list,
    getId: (c) => c.id,
    actions: (c) => ["logs", ...(c.state === "running" ? ["restart"] : []), mainAction(c).action],
    skipFirstAction: true,
    enabled: logsOf === null,
    query: filter,
    setQuery: setFilter,
    onEnter: (c, action) => press(c, action ?? "logs"),
  });
  const { pending, confirm } = useConfirm(`${nav.selectedId} ${nav.action}`);

  /** From the keyboard, stopping and restarting need a second Enter. */
  const press = (c: Container, action: string) => {
    if (action === "logs") {
      setLogsOf(c);
      return;
    }
    if (c.id in busy) return;
    const main = mainAction(c);
    if ((action === "restart" || action === "stop") && !confirm(`${action} ${c.id}`)) return;
    if (action === "restart") run(c, "restart", "Reiniciando");
    else run(c, main.action, main.busy);
  };

  // This screen stays mounted: its mark is still on this container after Esc.
  if (logsOf) return <LogsView container={logsOf} onBack={() => setLogsOf(null)} />;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-2 p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <SearchField
          wrapperClassName="flex-1"
          {...nav.homeProps}
          aria-label="Filtrar containers"
          placeholder="Nome, imagem ou projeto…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <GhostButton aria-label="Atualizar" onClick={reload}>
          <RotateCcw size={13} />
        </GhostButton>
      </div>

      {message && (
        <div role="alert" className="mx-3 mt-2 rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-500">
          {message}
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1">
        {list.length === 0 && !error && (
          <div className="text-sm text-zinc-500 text-center mt-10">
            {containers ? "Nenhum container encontrado." : "Buscando containers…"}
          </div>
        )}
        {list.map((c) => {
          const main = mainAction(c);
          const isBusy = c.id in busy;
          return (
            <div
              key={c.id}
              {...nav.rowProps(c)}
              className={cn("flex items-center gap-3 px-4 py-2", rowClass(c.id === nav.selectedId))}
            >
              <span
                className={cn(
                  "size-2 rounded-full shrink-0",
                  c.state === "running" ? "bg-emerald-500" : c.exitCode ? "bg-red-500" : "bg-zinc-500",
                )}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">
                    {c.name}
                  </span>
                  <span className="text-[10px] text-zinc-500 shrink-0">
                    {isBusy
                      ? `${busy[c.id]}…`
                      : pending?.endsWith(` ${c.id}`)
                        ? "Pressione Enter de novo para confirmar"
                        : stateLabel(c)}
                  </span>
                  {c.ports.length > 0 && (
                    <span className="text-[10px] font-mono text-[var(--accent-color)] truncate">
                      :{c.ports.join(" :")}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono truncate">
                  {c.project ? `${c.project} · ` : ""}
                  {c.image}
                </div>
              </div>
              <GhostButton
                {...nav.actionProps(c, "logs")}
                aria-label={`Logs de ${c.name}`}
                onClick={() => setLogsOf(c)}
              >
                Logs
              </GhostButton>
              {c.state === "running" && (
                <GhostButton
                  {...nav.actionProps(c, "restart")}
                  aria-label={`Reiniciar ${c.name}`}
                  disabled={isBusy}
                  onClick={(e) =>
                    isKeyboardClick(e) ? press(c, "restart") : run(c, "restart", "Reiniciando")
                  }
                >
                  Reiniciar
                </GhostButton>
              )}
              <GhostButton
                {...nav.actionProps(c, main.action)}
                aria-label={`${main.label} ${c.name}`}
                disabled={isBusy}
                onClick={(e) => (isKeyboardClick(e) ? press(c, main.action) : run(c, main.action, main.busy))}
              >
                {main.label}
              </GhostButton>
            </div>
          );
        })}
      </div>

      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["→", "ações"],
          ["↵", pending ? "confirmar" : enterLabel(nav.action)],
          ["Esc", "voltar"],
        ]}
      >
        <span className="truncate">
          No launcher, digite <code className="font-mono">docker</code> e o nome.
        </span>
      </KeyHints>
    </div>
  );
}
