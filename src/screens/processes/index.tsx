import { useCallback, useEffect, useRef, useState } from "react";
import { useExpiringState } from "@/hooks/useExpiringState";
import { isKeyboardClick, useConfirm } from "@/hooks/useConfirm";
import { KeyHints } from "@/components/KeyHints";
import { useListNavigation } from "@/hooks/useListNavigation";
import { rowClass } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { findProcesses, killProcess, topProcesses } from "@/lib/api";
import type { ProcessInfo } from "@/types/backend";
import { GhostButton, SearchField } from "@/components/ui/field";
import { RotateCcw, X } from "@/icons";
import { formatMemory } from "./useProcessActions";

const TOP_LIMIT = 40;
const SEARCH_DELAY_MS = 200;

export function ProcessesScreen() {
  const [filter, setFilter] = useState("");
  const [list, setList] = useState<ProcessInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    let stale = false;
    const term = filter.trim();
    const t = setTimeout(
      () => {
        const req = term
          ? findProcesses(term, false).then((r) => r?.processes ?? [])
          : topProcesses(TOP_LIMIT);
        req
          .then((r) => {
            if (!stale) setList(r ?? []);
          })
          .catch(() => {
            if (!stale) setList([]);
          });
      },
      term ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [filter, tick]);

  // Session-critical processes need a second click within a few seconds.
  const [confirm, setConfirm] = useExpiringState<number>(4000);

  const nav = useListNavigation({
    items: list,
    getId: (p) => String(p.pid),
    actions: () => ["term", "force"],
    query: filter,
    setQuery: setFilter,
    onEnter: (p, action) => killWithEnter(p, action === "force"),
  });
  const { pending, confirm: confirmKey } = useConfirm(`${nav.selectedId} ${nav.action}`);

  /** From the keyboard, killing always needs a second Enter. */
  const killWithEnter = (p: ProcessInfo, force: boolean) => {
    if (confirmKey(`${force} ${p.pid}`)) void signal(p, force);
  };

  /** A click only needs a second one on critical processes. */
  const press = (e: React.MouseEvent, p: ProcessInfo, force: boolean) =>
    isKeyboardClick(e) ? killWithEnter(p, force) : void kill(p, force);

  const kill = async (p: ProcessInfo, force: boolean) => {
    if (p.critical && confirm !== p.pid) {
      setConfirm(p.pid);
      setError(`${p.name} é essencial para a sessão: clique de novo para confirmar.`);
      return;
    }
    setConfirm(null);
    await signal(p, force);
  };

  const signal = async (p: ProcessInfo, force: boolean) => {
    try {
      await killProcess(p.pid, force);
      setError(null);
    } catch (e) {
      setError(`${p.name} (PID ${p.pid}): ${String(e)}`);
    }
    timers.current.push(window.setTimeout(reload, 400));
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-2 p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <SearchField
          wrapperClassName="flex-1"
          {...nav.homeProps}
          aria-label="Filtrar processos"
          placeholder="Nome, PID ou porta…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <GhostButton aria-label="Atualizar" onClick={reload}>
          <RotateCcw size={13} />
        </GhostButton>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mt-2 flex items-center gap-2 rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-500"
        >
          <span className="flex-1">{error}</span>
          <button aria-label="Fechar aviso" onClick={() => setError(null)}>
            <X size={12} />
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1">
        {list.length === 0 && (
          <div className="text-sm text-zinc-500 text-center mt-10">Nenhum processo encontrado.</div>
        )}
        {list.map((p) => (
          <div
            key={p.pid}
            {...nav.rowProps(p)}
            className={cn("flex items-center gap-3 px-4 py-2", rowClass(String(p.pid) === nav.selectedId))}
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">
                  {p.name}
                </span>
                <span className="text-[10px] font-mono text-zinc-500">PID {p.pid}</span>
                {pending?.endsWith(` ${p.pid}`) && (
                  <span className="text-[10px] text-red-500">Pressione Enter de novo para confirmar</span>
                )}
                {p.critical && <span className="text-[10px] text-amber-500">sessão</span>}
                {p.ports.length > 0 && (
                  <span className="text-[10px] font-mono text-[var(--accent-color)]">
                    :{p.ports.join(" :")}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-zinc-500 font-mono truncate">{p.command}</div>
            </div>
            <span className="text-xs font-mono text-zinc-500 w-16 text-right">
              {formatMemory(p.memoryKb)}
            </span>
            <GhostButton
              {...nav.actionProps(p, "term")}
              aria-label={`Encerrar ${p.name} ${p.pid}`}
              onClick={(e) => press(e, p, false)}
            >
              Encerrar
            </GhostButton>
            <GhostButton
              {...nav.actionProps(p, "force")}
              aria-label={`Forçar ${p.name} ${p.pid}`}
              onClick={(e) => press(e, p, true)}
              className="hover:text-red-500"
            >
              Forçar
            </GhostButton>
          </div>
        ))}
      </div>

      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["→", "ações"],
          ["↵", pending ? "confirmar" : nav.action === "force" ? "forçar" : "encerrar"],
          ["Esc", "voltar"],
        ]}
      >
        <span className="truncate">
          "Encerrar" envia SIGTERM; "Forçar", SIGKILL. No launcher:{" "}
          <code className="font-mono">kill node</code>, <code className="font-mono">porta 3000</code>.
        </span>
      </KeyHints>
    </div>
  );
}
