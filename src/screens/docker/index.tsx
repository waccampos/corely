import { useState } from "react";
import type { Container, ContainerAction } from "@/types/backend";
import { GhostButton, SearchField } from "@/components/ui/field";
import { RotateCcw } from "@/icons";
import { isKeyboardClick, useConfirm } from "@/hooks/useConfirm";
import { cn } from "@/lib/utils";
import { LogsView } from "./components/LogsView";
import { filterContainers, mainAction, stateLabel } from "./lib.docker";
import { useContainers } from "./useContainers";

export function DockerScreen() {
  const { containers, error, busy, reload, act } = useContainers(true);
  const [filter, setFilter] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [logsOf, setLogsOf] = useState<Container | null>(null);

  const { pending, confirm } = useConfirm();

  if (logsOf) return <LogsView container={logsOf} onBack={() => setLogsOf(null)} />;

  const run = (c: Container, action: ContainerAction, label: string) => {
    setActionError(null);
    act(c, action, label).catch((e: Error) => setActionError(e.message));
  };

  const list = filterContainers(containers ?? [], filter);
  const message = error ?? actionError;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-2 p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <SearchField
          wrapperClassName="flex-1"
          autoFocus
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
              className="flex items-center gap-3 px-4 py-2 hover:bg-zinc-200/40 dark:hover:bg-zinc-800/40"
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
              <GhostButton aria-label={`Logs de ${c.name}`} onClick={() => setLogsOf(c)}>
                Logs
              </GhostButton>
              {c.state === "running" && (
                <GhostButton
                  aria-label={`Reiniciar ${c.name}`}
                  disabled={isBusy}
                  onClick={(e) => {
                    if (isKeyboardClick(e) && !confirm(`restart ${c.id}`)) return;
                    run(c, "restart", "Reiniciando");
                  }}
                >
                  Reiniciar
                </GhostButton>
              )}
              <GhostButton
                aria-label={`${main.label} ${c.name}`}
                disabled={isBusy}
                onClick={(e) => {
                  if (main.action === "stop" && isKeyboardClick(e) && !confirm(`stop ${c.id}`)) return;
                  run(c, main.action, main.busy);
                }}
              >
                {main.label}
              </GhostButton>
            </div>
          );
        })}
      </div>

      <div className="h-9 border-t border-zinc-200 dark:border-zinc-800 flex items-center px-4 shrink-0 text-[10px] text-zinc-600">
        Dica: no launcher, digite <code className="font-mono mx-1">docker</code> e o nome do container para
        iniciar ou parar.
      </div>
    </div>
  );
}
