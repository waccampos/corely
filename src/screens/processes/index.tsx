import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GhostButton, TextField } from "@/components/ui/field";
import { Search, RotateCcw, X } from "@/icons";
import type { FindResult, ProcessInfo } from "./useProcessActions";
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
          ? invoke<FindResult>("find_processes", { query: term, portsOnly: false }).then(
              (r) => r?.processes ?? [],
            )
          : invoke<ProcessInfo[]>("top_processes", { limit: TOP_LIMIT });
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
  const [confirm, setConfirm] = useState<number | null>(null);
  useEffect(() => {
    if (confirm === null) return;
    const t = setTimeout(() => setConfirm(null), 4000);
    return () => clearTimeout(t);
  }, [confirm]);

  const kill = async (p: ProcessInfo, force: boolean) => {
    if (p.critical && confirm !== p.pid) {
      setConfirm(p.pid);
      setError(`${p.name} é essencial para a sessão: clique de novo para confirmar.`);
      return;
    }
    setConfirm(null);
    try {
      await invoke("kill_process", { pid: p.pid, force });
      setError(null);
    } catch (e) {
      setError(`${p.name} (PID ${p.pid}): ${String(e)}`);
    }
    timers.current.push(window.setTimeout(reload, 400));
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-2 p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <div className="relative flex-1">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <TextField
            autoFocus
            aria-label="Filtrar processos"
            placeholder="Nome, PID ou porta…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="pl-7"
          />
        </div>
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
            className="flex items-center gap-3 px-4 py-2 hover:bg-zinc-200/40 dark:hover:bg-zinc-800/40"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">
                  {p.name}
                </span>
                <span className="text-[10px] font-mono text-zinc-500">PID {p.pid}</span>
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
            <GhostButton aria-label={`Encerrar ${p.name} ${p.pid}`} onClick={() => kill(p, false)}>
              Encerrar
            </GhostButton>
            <GhostButton
              aria-label={`Forçar ${p.name} ${p.pid}`}
              onClick={() => kill(p, true)}
              className="hover:text-red-500"
            >
              Forçar
            </GhostButton>
          </div>
        ))}
      </div>

      <div className="h-9 border-t border-zinc-200 dark:border-zinc-800 flex items-center px-4 shrink-0 text-[10px] text-zinc-600">
        Dica: no launcher, digite <code className="font-mono mx-1">kill node</code> ou{" "}
        <code className="font-mono mx-1">porta 3000</code>. "Encerrar" envia SIGTERM; "Forçar" envia SIGKILL.
      </div>
    </div>
  );
}
