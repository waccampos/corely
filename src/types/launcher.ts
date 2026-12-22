import type { CalcResult } from "./backend";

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
  ActionEntry | AppEntry | SystemEntry | FileEntry | ExtensionEntry | ClipboardEntry | CalculatorEntry;
