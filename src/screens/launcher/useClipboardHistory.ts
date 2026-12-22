import { useCallback, useEffect, useState } from "react";
import { useTauriEvent } from "@/hooks/useTauriEvent";
import { getClipboardHistory } from "@/lib/api";
import type { ClipItem } from "@/types/backend";

/** Clipboard history, refreshed when something is copied in another app. */
export function useClipboardHistory(): ClipItem[] {
  const [history, setHistory] = useState<ClipItem[]>([]);

  const load = useCallback(() => {
    getClipboardHistory()
      .then((h) => setHistory(Array.isArray(h) ? h : []))
      .catch(() => {});
  }, []);

  useEffect(load, [load]);
  useTauriEvent("clipboard-updated", load);

  return history;
}
