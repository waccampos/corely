import type { Container, ContainerAction } from "@/types/backend";
import { splitKeyword } from "@/extensions/actions";
import { fold } from "@/lib/text";

/** The filter after "docker ", or null when it isn't a Docker command. */
export function parseDockerQuery(query: string): string | null {
  const [word, term, hadSpace] = splitKeyword(query);
  return hadSpace && word.toLowerCase() === "docker" ? term : null;
}

/** Every word must appear in the name, image or project. */
export function filterContainers(list: Container[], term: string): Container[] {
  const words = fold(term).split(" ").filter(Boolean);
  return list.filter((c) => {
    const text = fold(`${c.name} ${c.image} ${c.project ?? ""}`);
    return words.every((w) => text.includes(w));
  });
}

const STATES: Record<string, string> = {
  running: "rodando",
  exited: "parado",
  created: "criado",
  paused: "pausado",
  restarting: "reiniciando",
  removing: "removendo",
  dead: "com falha",
};

export function stateLabel(c: Container): string {
  if (c.state === "exited" && c.exitCode) return `parado (código ${c.exitCode})`;
  return STATES[c.state] ?? c.state;
}

/** The action that toggles the container, and how to name it. */
export function mainAction(c: Container): { action: ContainerAction; label: string; busy: string } {
  switch (c.state) {
    case "running":
    case "restarting":
      return { action: "stop", label: "Parar", busy: "Parando" };
    case "paused":
      return { action: "unpause", label: "Retomar", busy: "Retomando" };
    default:
      return { action: "start", label: "Iniciar", busy: "Iniciando" };
  }
}

export function describe(c: Container): string {
  const parts = [stateLabel(c), c.image];
  if (c.ports.length) parts.push(`:${c.ports.join(" :")}`);
  if (c.project) parts.push(c.project);
  return parts.join(" · ");
}
