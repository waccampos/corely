import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface AppEntry {
  type: "app";
  id: string;
  name: string;
  exec: string;
  icon: string | null;
  description: string | null;
  keywords?: string[];
}

export interface SystemEntry {
  type: "system";
  id: string;
  name: string;
  exec: string;
  icon: string | null;
  description: string | null;
  keywords?: string[];
  /** Destructive: Enter must be pressed twice. */
  confirm?: boolean;
}

export interface FileEntry {
  type: "file";
  id: string;
  name: string;
  path: string;
  isDir: boolean;
}

export interface ExtensionEntry {
  type: "extension";
  id: string;
  name: string;
  desc: string;
  emoji: string;
  color: string;
  screen?: string;
  keywords?: string[];
}

export interface ClipboardEntry {
  type: "clipboard";
  id: string;
  name: string;
  content: string;
}

export type CalcKind = "math" | "currency" | "date" | "time" | "color" | "error";

/** Shape returned by the `calculate` Tauri command. */
export interface CalcResult {
  expression: string;
  value: string;
  detail: string | null;
  kind: CalcKind;
  color: string | null;
}

export interface CalculatorEntry extends CalcResult {
  type: "calculator";
  id: string;
  name: string;
}

/** Generic launcher row contributed by an extension (quicklinks, snippets…). */
export interface ActionEntry {
  type: "action";
  id: string;
  name: string;
  subtitle?: string;
  /** Emoji shown in the icon box. */
  icon: string;
  /** Performs the action; the action decides whether to hide the window. */
  run: () => void | Promise<void>;
}

export type LauncherItem =
  | ActionEntry
  | AppEntry
  | SystemEntry
  | FileEntry
  | ExtensionEntry
  | ClipboardEntry
  | CalculatorEntry;

export function useApps() {
  const [apps, setApps] = useState<LauncherItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    invoke<LauncherItem[]>("get_items")
      .then(setApps)
      .finally(() => setLoading(false));
  }, []);

  return { apps, loading };
}
