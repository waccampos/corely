/** Payloads exchanged with the Tauri commands (mirror the Rust structs). */

export type ItemType = "code" | "url" | "text";

export interface ClipItem {
  id: number;
  type: ItemType;
  content: string;
  timestamp: number;
}

export type AnswerKind = "math" | "currency" | "date" | "time" | "color" | "error";

export interface Answer {
  expression: string;
  value: string;
  detail: string | null;
  kind: AnswerKind;
  color: string | null;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  command: string;
  ports: number[];
  memoryKb: number;
  /** Part of the desktop session (gnome-shell, systemd…): needs confirmation. */
  critical: boolean;
}

export interface FindResult {
  processes: ProcessInfo[];
  portOwnedByOtherUser: boolean;
}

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

export interface Timer {
  id: number;
  label: string;
  /** Unix time in ms. */
  dueAt: number;
  /** Null for a reminder at a fixed time. */
  durationMs: number | null;
}

export interface Container {
  id: string;
  name: string;
  image: string;
  /** "running", "exited", "paused", "created", "restarting"… */
  state: string;
  /** Set for a stopped container. */
  exitCode: number | null;
  /** Ports reachable from the host. */
  ports: string[];
  /** Compose project. */
  project: string | null;
}

export type ContainerAction = "start" | "stop" | "restart" | "unpause";

export interface Shortcut {
  action: string;
  keys: string[];
}

export type WindowAction =
  | "left-half"
  | "right-half"
  | "top-half"
  | "bottom-half"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "maximize"
  | "almost-maximize"
  | "center";
