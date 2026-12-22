import { useMemo } from "react";
import type { ActionEntry } from "@/types/launcher";
import type { ActionGroup } from "@/extensions/actions";
import { useApp } from "@/context/AppContext";
import { describe, filterContainers, mainAction, parseDockerQuery } from "./lib.docker";
import { useContainers } from "./useContainers";

const info = (id: string, icon: string, name: string, subtitle?: string): ActionEntry => ({
  type: "action",
  id,
  icon,
  name,
  subtitle,
  run: () => {},
});

export function useDockerActions(query: string, enabled = true): ActionGroup[] {
  const { setScreen } = useApp();
  const term = enabled ? parseDockerQuery(query) : null;
  const { containers, error, busy, act } = useContainers(term !== null);

  return useMemo(() => {
    if (term === null) return [];
    const items: ActionEntry[] = [];
    if (error) {
      items.push(info("docker:error", "⚠️", error));
    } else if (!containers) {
      items.push(info("docker:loading", "⏳", "Buscando containers…"));
    } else {
      const matches = filterContainers(containers, term);
      if (matches.length === 0) {
        const name = term ? `Nenhum container encontrado para "${term}"` : "Nenhum container criado";
        items.push(info("docker:none", "🔍", name));
      }
      for (const c of matches) {
        const id = `docker:${c.id}`;
        if (busy[c.id]) {
          items.push(info(id, "⏳", `${busy[c.id]} ${c.name}…`, describe(c)));
          continue;
        }
        const main = mainAction(c);
        items.push({
          type: "action",
          id,
          icon: c.state === "running" ? "🟢" : "⚪",
          name: `${main.label} ${c.name}`,
          subtitle: describe(c),
          run: () => act(c, main.action, main.busy),
        });
      }
    }
    items.push({
      type: "action",
      id: "docker:screen",
      icon: "🐳",
      name: "Abrir painel do Docker",
      subtitle: "Logs, reiniciar e todos os containers",
      run: () => setScreen("docker"),
    });
    return [{ title: "Docker", position: "top", items }];
  }, [term, containers, error, busy, act, setScreen]);
}
