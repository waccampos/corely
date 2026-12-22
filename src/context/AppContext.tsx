import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Extension } from "@/data";
import { ACCENT_PRESETS, EXTENSIONS_DATA } from "@/data";
import { usePersistedState } from "@/hooks/usePersistedState";
import { check } from "@tauri-apps/plugin-updater";

export type Screen =
  | "launcher"
  | "clipboard"
  | "colorpicker"
  | "password"
  | "jsonformatter"
  | "quicklinks"
  | "snippets"
  | "processes"
  | "emoji"
  | "scripts"
  | "windows"
  | "docker"
  | "qrcode"
  | "timers"
  | "settings";
export type Theme = "dark" | "light";

interface AppContextValue {
  theme: Theme;
  setTheme: (t: Theme) => void;
  /** Effective accent for the current theme. */
  accent: string;
  /** What the user picked: a preset (either variant) or a custom color. */
  accentChoice: string;
  setAccent: (c: string) => void;
  animations: boolean;
  setAnimations: (v: boolean) => void;
  compact: boolean;
  setCompact: (v: boolean) => void;
  showIcons: boolean;
  setShowIcons: (v: boolean) => void;
  transparency: boolean;
  setTransparency: (v: boolean) => void;
  transparencyAmount: number;
  setTransparencyAmount: (v: number) => void;
  closeOnBlur: boolean;
  setCloseOnBlur: (v: boolean) => void;
  fileSearch: boolean;
  setFileSearch: (v: boolean) => void;
  maxResults: number;
  setMaxResults: (v: number) => void;
  screen: Screen;
  setScreen: (s: Screen) => void;
  exts: Extension[];
  toggleExt: (id: number) => void;
  updateAvailable: boolean;
  installUpdate: () => Promise<void>;
}

const AppContext = createContext<AppContextValue>({} as AppContextValue);

export const useApp = () => useContext(AppContext);

/** A preset follows the theme (dark/light variant); a custom color doesn't. */
export function resolveAccent(choice: string, theme: Theme): string {
  const preset = ACCENT_PRESETS.find((p) => p.dark === choice || p.light === choice);
  return preset ? preset[theme] : choice;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = usePersistedState<Theme>("corely-theme", "dark");
  const [accentChoice, setAccent] = usePersistedState<string>("corely-accent", "#00e676");
  const accent = resolveAccent(accentChoice, theme);
  const [animations, setAnimations] = usePersistedState<boolean>("corely-animations", true);
  const [compact, setCompact] = usePersistedState<boolean>("corely-compact", false);
  const [showIcons, setShowIcons] = usePersistedState<boolean>("corely-icons", true);
  const [transparency, setTransparency] = usePersistedState<boolean>("corely-transparency", true);
  const [transparencyAmount, setTransparencyAmount] = usePersistedState<number>(
    "corely-transparency-amount",
    75,
  );
  const [closeOnBlur, setCloseOnBlur] = usePersistedState<boolean>("corely-close-on-blur", true);
  const [fileSearch, setFileSearch] = usePersistedState<boolean>("corely-file-search", true);
  const [maxResults, setMaxResults] = usePersistedState<number>("corely-max-results", 8);
  const [screen, setScreen] = useState<Screen>("launcher");
  const [exts, setExtsState] = useState<Extension[]>(() => {
    try {
      const saved = localStorage.getItem("corely-exts");
      if (saved) {
        const map: Record<number, boolean> = JSON.parse(saved);
        return EXTENSIONS_DATA.map((e) => ({ ...e, enabled: map[e.id] ?? e.enabled }));
      }
    } catch {
      /* corrupted value: fall back to defaults */
    }
    return EXTENSIONS_DATA;
  });
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const pendingUpdate = useRef<Awaited<ReturnType<typeof check>>>(null);

  const toggleExt = (id: number) => {
    setExtsState((prev) => {
      const next = prev.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e));
      const map = Object.fromEntries(next.map((e) => [e.id, e.enabled]));
      localStorage.setItem("corely-exts", JSON.stringify(map));
      return next;
    });
  };

  const installUpdate = async () => {
    if (!pendingUpdate.current) return;
    await pendingUpdate.current.downloadAndInstall();
  };

  useEffect(() => {
    check()
      .then((update) => {
        if (update?.available) {
          pendingUpdate.current = update;
          setUpdateAvailable(true);
        }
      })
      .catch((err) => {
        console.error("[updater] check error:", err);
      });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle("no-anim", !animations);
  }, [animations]);

  useEffect(() => {
    const r = parseInt(accent.slice(1, 3), 16);
    const g = parseInt(accent.slice(3, 5), 16);
    const b = parseInt(accent.slice(5, 7), 16);
    const root = document.documentElement;
    root.style.setProperty("--accent-color", accent);
    root.style.setProperty("--accent-dim", `rgba(${r},${g},${b},0.08)`);
    root.style.setProperty("--accent-border", `rgba(${r},${g},${b},0.22)`);
  }, [accent]);

  return (
    <AppContext.Provider
      value={{
        theme,
        setTheme,
        accent,
        accentChoice,
        setAccent,
        animations,
        setAnimations,
        compact,
        setCompact,
        showIcons,
        setShowIcons,
        transparency,
        setTransparency,
        transparencyAmount,
        setTransparencyAmount,
        closeOnBlur,
        setCloseOnBlur,
        fileSearch,
        setFileSearch,
        maxResults,
        setMaxResults,
        screen,
        setScreen,
        exts,
        toggleExt,
        updateAvailable,
        installUpdate,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
