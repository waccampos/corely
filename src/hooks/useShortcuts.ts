import { useState, useEffect } from "react";
import * as api from "@/lib/api";
import type { Shortcut } from "@/types/backend";

export function useShortcuts() {
  const [shortcuts, setShortcuts] = useState<Shortcut[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getShortcuts()
      .then((s) => setShortcuts(Array.isArray(s) ? s : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  /** Resolves to an error message (invalid or taken), or null when saved. */
  const updateShortcut = async (index: number, keys: string[]): Promise<string | null> => {
    try {
      await api.saveShortcut(index, keys);
    } catch (e) {
      return String(e);
    }
    setShortcuts((prev) => prev.map((s, i) => (i === index ? { ...s, keys } : s)));
    return null;
  };

  const resetShortcuts = async () => {
    setShortcuts(await api.resetShortcuts());
  };

  return { shortcuts, updateShortcut, resetShortcuts, loading };
}
