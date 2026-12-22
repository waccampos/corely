import { useMemo } from "react";
import type { ActionEntry } from "@/types/launcher";
import type { ActionGroup } from "@/extensions/actions";
import { applyWindowAction } from "@/lib/api";
import { matchWindowCommands } from "./lib.windows";

export function useWindowActions(query: string, enabled = true): ActionGroup[] {
  return useMemo(() => {
    const match = enabled ? matchWindowCommands(query) : null;
    if (!match) return [];
    const items: ActionEntry[] = match.commands.map((c) => ({
      type: "action",
      id: `window:${c.action}`,
      icon: c.icon,
      name: `Janela: ${c.name}`,
      subtitle: "Organiza a janela que estava em foco antes do launcher",
      run: () => applyWindowAction(c.action),
    }));
    return [{ title: "Janelas", position: match.position, items }];
  }, [query, enabled]);
}
