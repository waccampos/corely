import { invoke } from "@tauri-apps/api/core";

export type ScriptMode = "silent" | "output" | "copy";

export interface ScriptInfo {
  path: string;
  fileName: string;
  title: string;
  description: string | null;
  icon: string | null;
  mode: ScriptMode;
  /** Placeholder for the single argument, when the script takes one. */
  argument: string | null;
}

export interface ScriptOutput {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
}

export interface ScriptRun {
  script: ScriptInfo;
  argument: string | null;
  output: ScriptOutput;
}

export const listScripts = () => invoke<ScriptInfo[]>("list_scripts");
export const runScript = (script: ScriptInfo, argument: string | null) =>
  invoke<ScriptOutput>("run_script", { path: script.path, argument });

export const succeeded = (o: ScriptOutput) => !o.timedOut && o.code === 0;

/** One-line summary of a failed run, for the launcher footer. */
export function failureMessage(script: ScriptInfo, o: ScriptOutput): string {
  if (o.timedOut) return `${script.title}: tempo esgotado (30 s)`;
  const detail = o.stderr.trim().split("\n").pop() || o.stdout.trim().split("\n").pop() || "";
  return `${script.title} saiu com código ${o.code ?? "?"}${detail ? `: ${detail}` : ""}`;
}

/** Lowercase, no accents, single spaces. */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export interface ScriptMatch {
  script: ScriptInfo;
  /** Text after the title, passed as the argument ("Olá do Corely Ana"). */
  argument: string | null;
  /** The query names the script fully: an explicit command. */
  explicit: boolean;
}

/**
 * The text after the title's words, as the user typed it. Splits by word
 * count instead of string length, which differs once accents are folded
 * (or written decomposed).
 */
function splitArgument(query: string, foldedTitle: string): string | null {
  const words = foldedTitle.split(/\s+/).length;
  const m = query.trim().match(new RegExp(`^(?:\\S+\\s+){${words}}([\\s\\S]*)$`));
  return m?.[1].trim() || null;
}

export function matchScripts(scripts: ScriptInfo[], query: string): ScriptMatch[] {
  const q = fold(query.trim());
  if (!q) return [];
  const out: ScriptMatch[] = [];
  for (const script of scripts) {
    const title = fold(script.title);
    if (q === title) {
      out.push({ script, argument: null, explicit: true });
    } else if (script.argument && q.startsWith(`${title} `)) {
      out.push({ script, argument: splitArgument(query, title), explicit: true });
    } else if (q.length >= 2 && (title.includes(q) || fold(script.fileName).includes(q))) {
      out.push({ script, argument: null, explicit: false });
    }
  }
  return out.sort((a, b) => Number(b.explicit) - Number(a.explicit));
}

/**
 * Runs started from the launcher in "output" mode, handed to the Scripts
 * screen: delivered live when it is mounted, otherwise kept for its next mount.
 */
let pendingRun: ScriptRun | null = null;
const listeners = new Set<(run: ScriptRun) => void>();

export function publishRun(run: ScriptRun) {
  if (listeners.size) {
    pendingRun = null;
    listeners.forEach((l) => l(run));
  } else {
    pendingRun = run;
  }
}

export function takePendingRun(): ScriptRun | null {
  const run = pendingRun;
  pendingRun = null;
  return run;
}

export function subscribeRuns(listener: (run: ScriptRun) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * A script picked in the launcher that needs an argument nobody typed: the
 * Scripts screen opens with it selected and the field focused.
 */
let pendingSelection: string | null = null;
export const requestScriptSelection = (path: string) => {
  pendingSelection = path;
};
export function takePendingSelection(): string | null {
  const path = pendingSelection;
  pendingSelection = null;
  return path;
}

/** Paths currently running: the same script never runs twice at once. */
const running = new Set<string>();

export async function withRunGuard<T>(script: ScriptInfo, fn: () => Promise<T>): Promise<T> {
  if (running.has(script.path)) throw new Error(`${script.title} já está rodando`);
  running.add(script.path);
  try {
    return await fn();
  } finally {
    running.delete(script.path);
  }
}

/**
 * Bumped whenever the launcher window regains focus (it was hidden and
 * summoned again): a slow script finishing later must not hide the window
 * or switch screens under the user's new search.
 */
let session = 0;
if (typeof window !== "undefined")
  window.addEventListener("focus", () => {
    session++;
  });
export const currentSession = () => session;

/**
 * The user moved on (typed another search, opened another screen): a script
 * finishing now must not hide Corely or switch screens either.
 */
export const noteUserActivity = () => {
  session++;
};
