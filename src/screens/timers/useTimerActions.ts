import { useMemo } from "react";
import type { ActionEntry } from "@/types/launcher";
import type { ActionGroup } from "@/extensions/actions";
import { useApp } from "@/context/AppContext";
import { createTimer, hideWindow } from "@/lib/api";
import { formatDue, formatDuration, parseTimer, splitTimerQuery } from "./lib.timers";

const HINTS = {
  timer: "Ex.: timer 10m café · timer 1h30 · timer 45s",
  reminder: "Ex.: lembrar 15h reunião · lembrar amanhã às 9h pagar conta · lembrar em 20 min",
};

export function useTimerActions(query: string, enabled = true): ActionGroup[] {
  const { setScreen } = useApp();
  return useMemo(() => {
    const command = enabled ? splitTimerQuery(query) : null;
    if (!command) return [];
    const { mode, text } = command;
    const now = Date.now();
    const parsed = parseTimer(mode, text, now);
    const openScreen: ActionEntry = {
      type: "action",
      id: "timer:list",
      icon: "🗒️",
      name: "Ver timers e lembretes",
      subtitle: "Acompanhar ou cancelar os que estão ativos",
      run: () => setScreen("timers"),
    };
    if (!parsed) {
      const hint: ActionEntry = {
        type: "action",
        id: "timer:hint",
        icon: "💡",
        name: mode === "timer" ? "Digite a duração do timer" : "Digite quando e o que lembrar",
        subtitle: HINTS[mode],
        run: () => {},
      };
      return [{ title: "Timer", position: "top", items: text ? [hint, openScreen] : [openScreen, hint] }];
    }
    const kind = mode === "timer" ? `Timer de ${formatDuration(parsed.durationMs!)}` : "Lembrete";
    const create: ActionEntry = {
      type: "action",
      id: "timer:create",
      icon: mode === "timer" ? "⏱️" : "🔔",
      name: parsed.label ? `${kind}: ${parsed.label}` : kind,
      subtitle: `Avisa ${formatDue(parsed.dueAt, now)}`,
      run: async () => {
        // Counts from Enter, not from when the text was typed.
        const fresh = parseTimer(mode, text, Date.now()) ?? parsed;
        await createTimer(fresh.label, fresh.dueAt, fresh.durationMs);
        await hideWindow();
      },
    };
    return [{ title: "Timer", position: "top", items: [create, openScreen] }];
  }, [query, enabled, setScreen]);
}
