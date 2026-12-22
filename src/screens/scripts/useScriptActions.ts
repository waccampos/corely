import { useEffect, useMemo, useRef, useState } from "react";
import type { ActionEntry } from "@/types/launcher";
import { hideWindow, listScripts, runScript, writeClipboard } from "@/lib/api";
import type { ScriptInfo } from "@/types/backend";
import { useApp } from "@/context/AppContext";
import type { ActionGroup } from "@/extensions/actions";
import { copyAndHide } from "@/extensions/actions";
import {
  currentSession,
  failureMessage,
  matchScripts,
  publishRun,
  requestScriptSelection,
  succeeded,
  withRunGuard,
} from "./lib.scripts";

/**
 * Runs a script according to its mode. Throws with a readable message on
 * failure, which the launcher shows in its footer.
 */
export async function executeScript(
  script: ScriptInfo,
  argument: string | null,
  openOutput: () => void,
): Promise<void> {
  const started = currentSession();
  const output = await withRunGuard(script, () => runScript(script.path, argument));
  // Summoned again meanwhile: report, but don't hide or navigate.
  const stillHere = currentSession() === started;
  if (script.mode === "output") {
    publishRun({ script, argument, output });
    if (stillHere) openOutput();
    return;
  }
  if (!succeeded(output)) throw new Error(failureMessage(script, output));
  if (script.mode === "copy") {
    const text = output.stdout.replace(/\n+$/, "");
    if (!text) throw new Error(`${script.title} não imprimiu nada para copiar`);
    if (stillHere) await copyAndHide(text);
    else await writeClipboard(text);
  } else if (stillHere) {
    await hideWindow();
  }
}

/** Re-reads the folder each time a new search starts. */
export function useScriptList(active: boolean): ScriptInfo[] {
  const [scripts, setScripts] = useState<ScriptInfo[]>([]);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    listScripts()
      .then((l) => {
        if (alive) setScripts(Array.isArray(l) ? l : []);
      })
      .catch(() => {
        if (alive) setScripts([]);
      });
    return () => {
      alive = false;
    };
  }, [active]);
  return scripts;
}

export function useScriptActions(query: string, enabled = true): ActionGroup[] {
  const { setScreen } = useApp();
  const scripts = useScriptList(enabled && query.trim() !== "");
  const setScreenRef = useRef(setScreen);
  setScreenRef.current = setScreen;

  return useMemo(() => {
    if (!enabled) return [];
    const matches = matchScripts(scripts, query);
    if (matches.length === 0) return [];
    const toItem = ({ script, argument }: (typeof matches)[number]): ActionEntry => {
      const needsArgument = Boolean(script.argument) && !argument;
      const hint = needsArgument ? ` · Enter pede o argumento (${script.argument})` : "";
      const withArg = argument ? ` · argumento: ${argument}` : "";
      return {
        type: "action",
        id: `script:${script.path}`,
        icon: script.icon ?? "📜",
        name: script.title,
        subtitle: `${script.description ?? script.fileName}${withArg}${hint}`,
        // Missing argument: ask for it instead of running without one.
        run: needsArgument
          ? () => {
              requestScriptSelection(script.path);
              setScreenRef.current("scripts");
            }
          : () => executeScript(script, argument, () => setScreenRef.current("scripts")),
      };
    };
    return [
      { title: "Script", position: "auto", items: matches.filter((m) => m.explicit).map(toItem) },
      { title: "Scripts", position: "bottom", items: matches.filter((m) => !m.explicit).map(toItem) },
    ];
  }, [enabled, scripts, query]);
}
