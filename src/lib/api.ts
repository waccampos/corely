import { invoke } from "@tauri-apps/api/core";
import type {
  Answer,
  ClipItem,
  Container,
  ContainerAction,
  FindResult,
  ProcessInfo,
  ScriptInfo,
  ScriptOutput,
  Shortcut,
  Timer,
  WindowAction,
} from "@/types/backend";
import type { LauncherItem } from "@/types/launcher";

/**
 * Every Tauri command, typed. The only file that calls `invoke` (enforced by
 * ESLint): a renamed command or argument is fixed here and nowhere else.
 */

// Launcher
export const getItems = () => invoke<LauncherItem[]>("get_items");
export const searchFiles = (query: string) => invoke<LauncherItem[]>("search_files", { query });
export const launchApp = (id: string, exec: string) => invoke<void>("launch_app", { id, exec });
export const openPath = (path: string) => invoke<void>("open_path", { path });
export const getAnswer = (query: string) => invoke<Answer | null>("get_answer", { query });
export const hideWindow = () => invoke<void>("hide_window");

// Clipboard
export const getClipboardHistory = () => invoke<ClipItem[]>("get_clipboard_history");
export const deleteClipboardItem = (id: number) => invoke<void>("delete_clipboard_item", { id });
export const restoreClipboardItem = (item: ClipItem, index: number) =>
  invoke<void>("restore_clipboard_item", { item, index });
export const readClipboard = () => invoke<string>("read_clipboard");
export const writeClipboard = (text: string) => invoke<void>("write_clipboard", { text });
/** Kept out of the history and cleared after 45 s. */
export const writeSecretClipboard = (text: string) => invoke<void>("write_secret_clipboard", { text });
/** Copies, hides Corely and pastes into the app that was in front. */
export const pasteText = (text: string) => invoke<void>("paste_text", { text });

// Processes
export const findProcesses = (query: string, portsOnly: boolean) =>
  invoke<FindResult>("find_processes", { query, portsOnly });
export const topProcesses = (limit: number) => invoke<ProcessInfo[]>("top_processes", { limit });
export const killProcess = (pid: number, force: boolean) => invoke<void>("kill_process", { pid, force });

// Scripts
export const listScripts = () => invoke<ScriptInfo[]>("list_scripts");
export const runScript = (path: string, argument: string | null) =>
  invoke<ScriptOutput>("run_script", { path, argument });
export const openScriptsFolder = () => invoke<string>("open_scripts_folder");

// Timers and reminders
export const listTimers = () => invoke<Timer[]>("list_timers");
export const createTimer = (label: string, dueAt: number, durationMs: number | null) =>
  invoke<Timer>("create_timer", { label, dueAt, durationMs });
export const cancelTimer = (id: number) => invoke<void>("cancel_timer", { id });

// Docker
export const listContainers = () => invoke<Container[]>("list_containers");
export const containerAction = (id: string, action: ContainerAction) =>
  invoke<void>("container_action", { id, action });
export const containerLogs = (id: string) => invoke<string>("container_logs", { id });

// QR Code
/** One string per row, "1" for dark modules. */
export const generateQr = (text: string) => invoke<string[]>("generate_qr", { text });
export const copyQr = (text: string) => invoke<void>("copy_qr", { text });
/** Resolves to the path of the saved file. */
export const saveQr = (text: string) => invoke<string>("save_qr", { text });

// Global shortcuts
export const getShortcuts = () => invoke<Shortcut[]>("get_shortcuts");
export const saveShortcut = (index: number, keys: string[]) => invoke<void>("save_shortcut", { index, keys });
export const resetShortcuts = () => invoke<Shortcut[]>("reset_shortcuts");
export const suspendShortcuts = () => invoke<void>("suspend_shortcuts");
export const resumeShortcuts = () => invoke<void>("resume_shortcuts");

// Desktop
export const applyWindowAction = (action: WindowAction) => invoke<void>("window_action", { action });
/** Null when the user cancels. */
export const pickScreenColor = () => invoke<string | null>("pick_screen_color");
