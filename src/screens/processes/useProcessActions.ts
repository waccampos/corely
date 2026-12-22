import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ActionEntry } from "@/hooks/useApps";
import type { ActionGroup } from "@/extensions/actions";
import { splitKeyword } from "@/extensions/actions";

export interface ProcessInfo {
  pid: number;
  name: string;
  command: string;
  ports: number[];
  memoryKb: number;
  /** Part of the desktop session (gnome-shell, systemd…): needs confirmation. */
  critical: boolean;
}

export interface FindResult {
  processes: ProcessInfo[];
  portOwnedByOtherUser: boolean;
}

/** "kill node", "matar 3000", "porta 5173". */
const KILL_WORDS = ["kill", "matar", "encerrar"];
const PORT_WORDS = ["porta", "port"];
const SEARCH_DELAY_MS = 150;
const REFRESH_AFTER_KILL_MS = 600;

export interface ProcessQuery {
  term: string;
  portsOnly: boolean;
}

export function parseProcessQuery(query: string): ProcessQuery | null {
  const [word, term, hadSpace] = splitKeyword(query);
  const w = word.toLowerCase();
  if (!hadSpace) return null;
  if (KILL_WORDS.includes(w)) return { term, portsOnly: false };
  if (PORT_WORDS.includes(w) && /^\d*$/.test(term)) return { term, portsOnly: true };
  return null;
}

export function formatMemory(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} GB`;
  if (kb >= 1024) return `${Math.round(kb / 1024)} MB`;
  return `${kb} KB`;
}

function describe(p: ProcessInfo): string {
  const parts: string[] = [];
  if (p.ports.length) parts.push(`porta ${p.ports.join(", ")}`);
  parts.push(formatMemory(p.memoryKb));
  if (p.command && p.command !== p.name) parts.push(p.command);
  return parts.join(" · ");
}

const info = (id: string, icon: string, name: string, subtitle?: string): ActionEntry => ({
  type: "action",
  id,
  icon,
  name,
  subtitle,
  run: () => {},
});

/** Lifecycle of a process the user acted on, per search term. */
type Phase = "sending" | "alive" | "gone";

interface Rows {
  /** The term (and mode) these rows belong to: never shown for another one. */
  key: string;
  list: ProcessInfo[];
  /** PIDs present in the latest scan; other rows are kept only as placeholders. */
  alive: Set<number>;
  portOwnedByOtherUser: boolean;
}

/**
 * Keeps row positions stable across refreshes: the launcher selects by
 * index, so a vanished process stays as an inert "encerrado" row instead of
 * letting the next process slide under the selection.
 */
export function mergeRows(prev: ProcessInfo[], next: ProcessInfo[]): ProcessInfo[] {
  const byPid = new Map(next.map((p) => [p.pid, p]));
  const kept = prev.map((p) => byPid.get(p.pid) ?? p);
  const known = new Set(prev.map((p) => p.pid));
  return [...kept, ...next.filter((p) => !known.has(p.pid))];
}

export function useProcessActions(query: string, enabled = true): ActionGroup[] {
  const parsed = enabled ? parseProcessQuery(query) : null;
  const key = parsed ? `${parsed.portsOnly ? "port" : "any"}:${parsed.term}` : null;

  const [rows, setRows] = useState<Rows | null>(null);
  const [phase, setPhase] = useState<Record<number, Phase>>({});
  const [confirming, setConfirming] = useState<Set<number>>(new Set());
  const [status, setStatus] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // A new search starts with a clean slate.
  useEffect(() => {
    setPhase({});
    setConfirming(new Set());
    setStatus(null);
  }, [key]);

  useEffect(() => {
    if (!parsed || !parsed.term) return;
    let stale = false;
    const t = setTimeout(() => {
      invoke<FindResult>("find_processes", { query: parsed.term, portsOnly: parsed.portsOnly })
        .then((r) => {
          if (stale) return;
          const next = r?.processes ?? [];
          const alivePids = new Set(next.map((p) => p.pid));
          setRows((prev) => ({
            key: key!,
            list: prev?.key === key ? mergeRows(prev.list, next) : next,
            alive: alivePids,
            portOwnedByOtherUser: !!r?.portOwnedByOtherUser,
          }));
          // Only now do we know whether a signalled process survived.
          setPhase((prev) => {
            const out: Record<number, Phase> = {};
            for (const [pid, ph] of Object.entries(prev)) {
              const n = Number(pid);
              out[n] = alivePids.has(n) ? (ph === "sending" ? "alive" : ph) : "gone";
            }
            return out;
          });
        })
        .catch(() => {
          if (!stale) setRows({ key: key!, list: [], alive: new Set(), portOwnedByOtherUser: false });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refresh]);

  return useMemo(() => {
    if (!parsed) return [];
    const items: ActionEntry[] = [];
    if (status) items.push(info("process:status", "⚠️", status));

    const current = rows?.key === key ? rows : null;
    if (!parsed.term) {
      items.push(
        info(
          "process:hint",
          "💡",
          "Digite o nome, o PID ou a porta",
          "Ex.: kill node · kill 3000 · porta 5173",
        ),
      );
    } else if (!current) {
      items.push(info("process:loading", "⏳", "Buscando processos…"));
    } else if (current.list.length === 0) {
      items.push(
        current.portOwnedByOtherUser
          ? info(
              "process:other-user",
              "🔒",
              `A porta ${parsed.term} está em uso por um processo de outro usuário`,
              "Sem permissão para ver ou encerrar esse processo",
            )
          : info("process:none", "🔍", `Nenhum processo encontrado para "${parsed.term}"`),
      );
    }

    const signal = async (p: ProcessInfo, force: boolean) => {
      setPhase((prev) => ({ ...prev, [p.pid]: "sending" }));
      try {
        await invoke("kill_process", { pid: p.pid, force });
        setStatus(null);
      } catch (e) {
        setStatus(String(e));
        setPhase((prev) => {
          const { [p.pid]: _, ...rest } = prev;
          return rest;
        });
      }
      timers.current.push(window.setTimeout(() => setRefresh((n) => n + 1), REFRESH_AFTER_KILL_MS));
    };

    for (const p of current?.list ?? []) {
      const ph = current!.alive.has(p.pid) ? phase[p.pid] : "gone";
      const base = { type: "action" as const, id: `process:${p.pid}`, subtitle: describe(p) };
      if (ph === "gone") {
        items.push({ ...base, icon: "✅", name: `${p.name} (PID ${p.pid}) encerrado`, run: () => {} });
      } else if (ph === "sending") {
        items.push({ ...base, icon: "⏳", name: `Encerrando ${p.name} (PID ${p.pid})…`, run: () => {} });
      } else if (ph === "alive") {
        items.push({
          ...base,
          icon: "🔥",
          name: `${p.name} ainda está rodando: Enter força o encerramento`,
          run: () => signal(p, true),
        });
      } else if (p.critical && !confirming.has(p.pid)) {
        items.push({
          ...base,
          icon: "⚠️",
          name: `Encerrar ${p.name} (PID ${p.pid})`,
          subtitle: `Processo essencial da sessão: Enter para confirmar · ${describe(p)}`,
          run: () => setConfirming((prev) => new Set(prev).add(p.pid)),
        });
      } else {
        items.push({
          ...base,
          icon: "⛔",
          name: p.critical
            ? `Confirmar: encerrar ${p.name} (PID ${p.pid}) pode derrubar sua sessão`
            : `Encerrar ${p.name} (PID ${p.pid})`,
          run: () => signal(p, false),
        });
      }
    }
    return [{ title: "Processos", position: "top", items }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rows, phase, confirming, status]);
}
