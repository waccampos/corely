import { useEffect, useState } from "react";
import { useApp, type Screen } from "@/context/AppContext";
import { useExpiringState } from "@/hooks/useExpiringState";
import { hideWindow, launchApp, openPath, writeClipboard } from "@/lib/api";
import type { ActionEntry, LauncherItem } from "@/types/launcher";

interface Options {
  query: string;
  setQuery: (query: string) => void;
  /** Marked row: leaving it cancels a confirmation. */
  selectedId: string | null;
}

/** Runs launcher items and tracks what the footer says about it. */
export function useRunItem({ query, setQuery, selectedId }: Options) {
  const { setScreen } = useApp();
  const [error, setError] = useExpiringState<string>(5000);
  /** Name of the action still running (scripts can take seconds). */
  const [running, setRunning] = useState<string | null>(null);
  /** System command waiting for a second Enter (power off, reboot…). */
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(() => setError(null), [query, setError]);
  useEffect(() => setConfirming(null), [query, selectedId]);

  const runAction = (item: ActionEntry) => {
    setError(null);
    // Shown only when it takes a moment, so instant actions don't flicker.
    const slow = setTimeout(() => setRunning(item.name), 150);
    Promise.resolve()
      .then(() => item.run())
      .then(() => {
        // The action closed Corely (window moved, link opened…): start
        // fresh next time. Actions that stay open (kill → confirm) keep it.
        if (!document.hasFocus()) setQuery("");
      })
      .catch((e) => {
        console.error("[launcher] action failed:", e);
        setError(`Falha: ${e instanceof Error ? e.message : String(e)}`);
      })
      .finally(() => {
        clearTimeout(slow);
        setRunning((cur) => (cur === item.name ? null : cur));
      });
  };

  const run = (item: LauncherItem) => {
    if (item.type === "action") {
      runAction(item);
      return;
    }
    if (item.type === "extension") {
      if (item.screen) setScreen(item.screen as Screen);
      return;
    }
    // Done: hide and start fresh next time (no "desligar" left selected).
    const finish = () => {
      setQuery("");
      hideWindow();
    };
    if (item.type === "answer") {
      if (item.kind === "error") return;
      writeClipboard(item.value);
      finish();
      return;
    }
    if (item.type === "clipboard") {
      writeClipboard(item.content);
      finish();
      return;
    }
    if (item.type === "file") {
      // Opened with the default app, never executed.
      openPath(item.path)
        .then(finish)
        .catch((e) => setError(`Falha: ${String(e)}`));
      return;
    }
    if (item.type === "system" && item.confirm && confirming !== item.id) {
      setConfirming(item.id);
      return;
    }
    launchApp(item.id, item.exec);
    finish();
  };

  return { run, error, running, confirming };
}
