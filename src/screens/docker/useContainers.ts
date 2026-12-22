import { useCallback, useEffect, useRef, useState } from "react";
import { containerAction, listContainers } from "@/lib/api";
import type { Container, ContainerAction } from "@/types/backend";

/** Containers while `active`, and what is happening to each one. */
export function useContainers(active: boolean) {
  /** Null until the first answer. */
  const [containers, setContainers] = useState<Container[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Id → what is being done to it ("Parando"). */
  const [busy, setBusy] = useState<Record<string, string>>({});
  const running = useRef(new Set<string>());
  // Only the latest request counts: an older list must not undo a newer one.
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const list = await listContainers();
      if (request !== latest.current) return;
      setContainers(Array.isArray(list) ? list : []);
      setError(null);
    } catch (e) {
      if (request !== latest.current) return;
      setContainers([]);
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  /** Rejects with a readable message. Ignored while the container is busy. */
  const act = useCallback(
    async (c: Container, action: ContainerAction, label: string) => {
      if (running.current.has(c.id)) return;
      running.current.add(c.id);
      setBusy((prev) => ({ ...prev, [c.id]: label }));
      try {
        await containerAction(c.id, action);
      } catch (e) {
        throw new Error(`${c.name}: ${String(e)}`);
      } finally {
        // Reloads first, so the old state never flashes back.
        await reload();
        running.current.delete(c.id);
        setBusy(({ [c.id]: _, ...rest }) => rest);
      }
    },
    [reload],
  );

  return { containers, error, busy, reload, act };
}
