import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Shortcut } from "@/data";

export function useShortcuts() {
  const [shortcuts, setShortcuts] = useState<Shortcut[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    invoke<Shortcut[]>("get_shortcuts")
      .then((s) => setShortcuts(Array.isArray(s) ? s : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  /** Resolves to an error message (invalid or taken), or null when saved. */
  const updateShortcut = async (index: number, keys: string[]): Promise<string | null> => {
    try {
      await invoke("save_shortcut", { index, keys });
    } catch (e) {
      return String(e);
    }
    setShortcuts((prev) => prev.map((s, i) => (i === index ? { ...s, keys } : s)));
    return null;
  };

  const resetShortcuts = async () => {
    const defs = await invoke<Shortcut[]>("reset_shortcuts");
    setShortcuts(defs);
  };

  return { shortcuts, updateShortcut, resetShortcuts, loading };
}
