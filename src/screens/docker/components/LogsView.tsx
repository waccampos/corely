import { useCallback, useEffect, useRef, useState } from "react";
import { containerLogs } from "@/lib/api";
import type { Container } from "@/types/backend";
import { useCopy } from "@/hooks/useCopy";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { KeyHints } from "@/components/KeyHints";
import { GhostButton } from "@/components/ui/field";
import { RotateCcw } from "@/icons";

interface LogsViewProps {
  container: Container;
  onBack: () => void;
}

export function LogsView({ container, onBack }: LogsViewProps) {
  const [logs, setLogs] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { copied, copyText } = useCopy();
  const area = useRef<HTMLDivElement>(null);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let stale = false;
    containerLogs(container.id)
      .then((text) => {
        if (stale) return;
        setLogs(text);
        setError(null);
      })
      .catch((e) => {
        if (!stale) setError(String(e));
      });
    return () => {
      stale = true;
    };
  }, [container.id, tick]);

  // The newest lines are at the bottom.
  useEffect(() => {
    if (area.current) area.current.scrollTop = area.current.scrollHeight;
  }, [logs]);

  useEffect(() => area.current?.focus(), []);

  const { panelProps } = useFocusNavigation({ primary: true, scroll: area, onEscape: onBack });

  return (
    <div {...panelProps} data-nav-row className="flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-2 p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <GhostButton onClick={onBack}>← Voltar</GhostButton>
        <span className="flex-1 text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">
          Logs de {container.name}
        </span>
        <GhostButton disabled={!logs} onClick={() => logs && copyText(logs)}>
          {copied ? "Copiado" : "Copiar"}
        </GhostButton>
        <GhostButton aria-label="Atualizar logs" onClick={reload}>
          <RotateCcw size={13} />
        </GhostButton>
      </div>
      {error && (
        <div role="alert" className="mx-3 mt-2 rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-500">
          {error}
        </div>
      )}
      <div
        ref={area}
        tabIndex={0}
        data-nav-order={-1}
        aria-label="Texto dos logs"
        className="flex-1 overflow-y-auto p-4"
      >
        <pre className="font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-zinc-700 dark:text-zinc-300 select-text">
          {logs === null ? (error ? "" : "Carregando…") : logs || "Este container ainda não escreveu nada."}
        </pre>
      </div>
      <KeyHints
        keys={[
          ["↑↓", "rolar"],
          ["→", "botões"],
          ["Esc", "voltar para a lista"],
        ]}
      >
        Últimas 500 linhas
      </KeyHints>
    </div>
  );
}
