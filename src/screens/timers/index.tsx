import { useCallback, useEffect, useRef, useState } from "react";
import { useUndoKey } from "@/components/UndoBar";
import { KeyHints } from "@/components/KeyHints";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { cancelTimer, createTimer, listTimers } from "@/lib/api";
import type { Timer } from "@/types/backend";
import { useExpiringState } from "@/hooks/useExpiringState";
import { useTauriEvent } from "@/hooks/useTauriEvent";
import { Kbd } from "@/components/ui/kbd";
import { GhostButton, PrimaryButton, SectionLabel, TextField } from "@/components/ui/field";
import type { NewTimer } from "./lib.timers";
import { formatDue, formatDuration, formatRemaining, parseTimer, splitTimerQuery } from "./lib.timers";

const PRESETS_MIN = [5, 10, 25, 60];
const MINUTE = 60_000;

/** Accepts the launcher syntax, with or without the keyword. */
function parseInput(input: string, now: number): NewTimer | null {
  const command = splitTimerQuery(input);
  if (command) return parseTimer(command.mode, command.text, now);
  return parseTimer("reminder", input, now) ?? parseTimer("timer", input, now);
}

export function TimersScreen() {
  const [timers, setTimers] = useState<Timer[]>([]);
  const [input, setInput] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useExpiringState<Timer>(6000);

  const reload = useCallback(() => {
    listTimers()
      .then((l) => setTimers(Array.isArray(l) ? l : []))
      .catch((e) => setError(String(e)));
  }, []);
  useEffect(reload, [reload]);
  useTauriEvent("timers-updated", reload);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  /** Resolves to whether it worked. */
  const attempt = async (action: () => Promise<unknown>): Promise<boolean> => {
    try {
      await action();
      setError(null);
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setNow(Date.now());
      reload();
    }
  };

  const preview = parseInput(input, now);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = parseInput(input, Date.now());
    if (t && (await attempt(() => createTimer(t.label, t.dueAt, t.durationMs)))) setInput("");
  };

  const inputRef = useRef<HTMLInputElement>(null);
  useUnsavedWork(input.trim() !== "");
  const { panelProps } = useFocusNavigation({ primary: true });

  const cancel = async (t: Timer) => {
    // The neighbour takes the focus; without one, the field does.
    if (timers.length === 1) inputRef.current?.focus();
    if (await attempt(() => cancelTimer(t.id))) setRemoved(t);
  };

  const undo = (t: Timer) => {
    setRemoved(null);
    void attempt(() => createTimer(t.label, t.dueAt, t.durationMs));
  };
  useUndoKey(removed !== null, () => removed && undo(removed));

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div {...panelProps} className="flex flex-1 flex-col overflow-hidden">
        <form
          onSubmit={submit}
          className="flex flex-col gap-2 p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0"
        >
          <div data-nav-row className="flex gap-2">
            <TextField
              ref={inputRef}
              autoFocus
              aria-label="Novo timer ou lembrete"
              placeholder="10m café · 15h reunião · amanhã às 9h pagar conta"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <PrimaryButton type="submit" disabled={!preview}>
              Criar
            </PrimaryButton>
          </div>
          <div data-nav-row className="flex items-center gap-1 h-8 text-xs text-zinc-500">
            {input.trim() ? (
              <span>
                {preview
                  ? `Avisa ${formatDue(preview.dueAt, now)}${preview.label ? `: ${preview.label}` : ""}`
                  : "Não entendi quando avisar. Ex.: 10m, 15h, amanhã às 9h, 25/12 às 8h"}
              </span>
            ) : (
              PRESETS_MIN.map((min) => (
                <GhostButton
                  key={min}
                  type="button"
                  onClick={() => attempt(() => createTimer("", Date.now() + min * MINUTE, min * MINUTE))}
                >
                  {formatDuration(min * MINUTE)}
                </GhostButton>
              ))
            )}
          </div>
        </form>

        {error && (
          <div role="alert" className="mx-3 mt-2 rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-500">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          <SectionLabel>Ativos</SectionLabel>
          {timers.length === 0 && (
            <div className="text-sm text-zinc-500 text-center mt-10">Nenhum timer ou lembrete ativo.</div>
          )}
          {timers.map((t) => {
            const kind = t.durationMs ? `Timer de ${formatDuration(t.durationMs)}` : "Lembrete";
            const name = t.label || kind;
            return (
              <div key={t.id} className="flex items-center gap-3 py-2">
                <span className="text-lg">{t.durationMs ? "⏱️" : "🔔"}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">{name}</div>
                  <div className="text-[11px] text-zinc-500">
                    {t.label ? `${kind} · ` : ""}
                    {formatDue(t.dueAt, now)}
                  </div>
                </div>
                <span className="text-sm font-mono text-[var(--accent-color)]">
                  {formatRemaining(t.dueAt - now)}
                </span>
                <GhostButton aria-label={`Cancelar ${name}`} onClick={() => cancel(t)}>
                  Cancelar
                </GhostButton>
              </div>
            );
          })}
        </div>
      </div>
      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["←→", "tempos prontos"],
          ["↵", "criar ou cancelar"],
          ["Esc", "voltar"],
        ]}
      >
        {removed ? (
          <>
            <span>Cancelado.</span>
            <GhostButton onClick={() => undo(removed)}>Desfazer</GhostButton>
            <Kbd>Ctrl+Z</Kbd>
          </>
        ) : (
          <span className="truncate">
            Avisam mesmo com a janela fechada, enquanto o Corely estiver na bandeja.
          </span>
        )}
      </KeyHints>
    </div>
  );
}
