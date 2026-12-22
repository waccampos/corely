import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { autoHideSuspended } from "@/lib/autoHide";
import { noteUserActivity } from "@/screens/scripts/lib.scripts";
import { listen } from "@tauri-apps/api/event";
import type { Screen } from "@/context/AppContext";
import { AppProvider, useApp } from "@/context/AppContext";
import { Titlebar } from "@/components/Titlebar";
import { LauncherScreen } from "@/screens/launcher";
import { ClipboardScreen } from "@/screens/clipboard";
import { ColorPickerScreen } from "@/screens/colorpicker";
import { PasswordScreen } from "@/screens/password";
import { JsonFormatterScreen } from "@/screens/jsonformatter";
import { SettingsScreen } from "@/screens/settings";
import { QuicklinksScreen } from "@/screens/quicklinks";
import { SnippetsScreen } from "@/screens/snippets";
import { ProcessesScreen } from "@/screens/processes";
import { EmojiScreen } from "@/screens/emoji";
import { ScriptsScreen } from "@/screens/scripts";
import { WindowsScreen } from "@/screens/windows";

const SCREENS: Record<Screen, React.FC> = {
  launcher:      LauncherScreen,
  clipboard:     ClipboardScreen,
  colorpicker:   ColorPickerScreen,
  password:      PasswordScreen,
  jsonformatter: JsonFormatterScreen,
  quicklinks:    QuicklinksScreen,
  snippets:      SnippetsScreen,
  processes:     ProcessesScreen,
  emoji:         EmojiScreen,
  scripts:       ScriptsScreen,
  windows:       WindowsScreen,
  settings:      SettingsScreen,
};

function AppShell() {
  const { theme, transparency, transparencyAmount, closeOnBlur, screen, setScreen } = useApp();

  // Global "Histórico do Clipboard" shortcut (and others) ask for a screen.
  useEffect(() => {
    const off = listen<string>("corely://navigate", (e) => {
      if (e.payload in SCREENS) setScreen(e.payload as Screen);
    }).catch(() => () => {});
    return () => { off.then((fn) => fn()); };
  }, [setScreen]);

  // A slow script finishing after the user moved on must not hide Corely.
  useEffect(() => noteUserActivity(), [screen]);

  // The window keeps its screen when it regains focus: going back to the
  // launcher every time threw away unsaved work (snippet edits, JSON input).

  useEffect(() => {
    if (screen === "launcher") return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setScreen("launcher");
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [screen, setScreen]);

  useEffect(() => {
    if (!closeOnBlur) return;
    const handler = () => {
      if (!autoHideSuspended()) invoke("hide_window");
    };
    window.addEventListener("blur", handler);
    return () => window.removeEventListener("blur", handler);
  }, [closeOnBlur]);

  const isDark = theme === "dark";
  const alpha = (transparencyAmount / 100).toFixed(2);
  const winBg = transparency
    ? isDark ? `rgba(9,9,11,${alpha})` : `rgba(244,244,245,${alpha})`
    : isDark ? "#09090b" : "#fafafa";
  const winBorder = isDark ? "#27272a" : "#d4d4d8";

  const Screen = SCREENS[screen];

  return (
    <div className="w-screen h-screen flex items-center justify-center">
      <div
        className="flex flex-col overflow-hidden rounded-[12px]"
        style={{
          width: 920,
          height: 580,
          background: winBg,
          backdropFilter: transparency ? "blur(32px) saturate(180%)" : "none",
          WebkitBackdropFilter: transparency ? "blur(32px) saturate(180%)" : "none",
          border: `1px solid ${winBorder}`,
        }}
      >
        <Titlebar />
        <div className="flex flex-1 overflow-hidden">
          <Screen />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
