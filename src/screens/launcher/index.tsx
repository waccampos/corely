import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useApp } from "@/context/AppContext";
import { useApps, LauncherItem, ExtensionEntry, ClipboardEntry, CalculatorEntry, CalcResult, CalcKind } from "@/hooks/useApps";
import { useLauncherKeys } from "@/hooks/useLauncherKeys";
import { AppIcon } from "@/components/AppIcon";
import { Kbd } from "@/components/ui/kbd";
import { Search, X, ChevronRight } from "@/icons";
import { cn } from "@/common/utils";
import { ClipItem } from "../clipboard/types.clipboard";
import { useExtensionActions } from "@/extensions/useExtensionActions";

const SYSTEM_ICONS: Record<string, string> = {
  "system.shutdown": "🔴",
  "system.reboot": "🔄",
  "system.suspend": "💤",
  "system.volume.0": "🔇",
  "system.volume.10": "🔈",
  "system.volume.20": "🔈",
  "system.volume.30": "🔈",
  "system.volume.40": "🔉",
  "system.volume.50": "🔉",
  "system.volume.60": "🔉",
  "system.volume.70": "🔊",
  "system.volume.80": "🔊",
  "system.volume.90": "🔊",
  "system.volume.100": "🔊",
};

const CALC_GROUP: Record<CalcKind, string> = {
  math: "Calculadora",
  currency: "Câmbio",
  date: "Data",
  time: "Fuso horário",
  color: "Cor",
};

export function LauncherScreen() {
  const { compact, showIcons, exts, setScreen, fileSearch, maxResults } = useApp();
  const { apps, loading } = useApps();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [fileResults, setFileResults] = useState<LauncherItem[]>([]);
  const [clipHistory, setClipHistory] = useState<ClipItem[]>([]);
  const [calc, setCalc] = useState<CalculatorEntry | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    invoke<ClipItem[]>("get_clipboard_history")
      .then(setClipHistory)
      .catch(() => {});
  }, []);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useEffect(() => {
    const focusInput = () => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      // Forces WebKitGTK to commit native input state after programmatic focus,
      // preventing the first keypress from being swallowed.
      el.setSelectionRange(el.value.length, el.value.length);
    };
    requestAnimationFrame(() => requestAnimationFrame(focusInput));
    window.addEventListener("focus", focusInput);
    return () => window.removeEventListener("focus", focusInput);
  }, []);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (query.trim().length > 0) {
        setQuery("");
      } else {
        invoke("hide_window");
      }
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [query]);

  useEffect(() => {
    const q = query.trim();
    if (!fileSearch || q.length < 2) { setFileResults([]); return; }
    const timer = setTimeout(() => {
      invoke<LauncherItem[]>("search_files", { query: q })
        .then(setFileResults)
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [query, fileSearch]);

  useEffect(() => {
    const raw = query.trim();
    if (!raw) { setCalc(null); return; }
    let stale = false;
    invoke<CalcResult | null>("calculate", { query: raw })
      .then((r) => {
        if (stale) return;
        // Only a well-formed result becomes a card (never an empty/odd payload).
        const ok = r && typeof r.value === "string" && r.value !== "" && r.kind in CALC_GROUP;
        setCalc(ok ? { type: "calculator", id: "calculator", name: r.value, ...r } : null);
      })
      .catch(() => { if (!stale) setCalc(null); });
    return () => { stale = true; };
  }, [query]);

  const q = query.trim().toLowerCase();

  const appFiltered = useMemo(() => {
    if (!q) return apps;
    const matchedApps = apps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        ("description" in a ? a.description ?? "" : "").toLowerCase().includes(q)
    );
    return [...matchedApps, ...fileResults];
  }, [q, apps, fileResults]);

  const activeExtEntries = useMemo((): ExtensionEntry[] =>
    exts
      .filter((e) => e.enabled && (!q || e.name.toLowerCase().includes(q) || e.desc.toLowerCase().includes(q)))
      .map((e) => ({
        type: "extension" as const,
        id: String(e.id),
        name: e.name,
        desc: e.desc,
        emoji: e.emoji,
        color: e.color,
        screen: e.screen,
      })),
    [exts, q]
  );

  const clipEntries = useMemo((): ClipboardEntry[] =>
    clipHistory
      .filter((c) => !q || c.content.toLowerCase().includes(q))
      .slice(0, 5)
      .map((c) => ({
        type: "clipboard" as const,
        id: String(c.id),
        name: c.content,
        content: c.content,
      })),
    [clipHistory, q]
  );

  const extActions = useExtensionActions(query);

  const groups = useMemo(() => {
    const buckets: Record<string, LauncherItem[]> = {};
    appFiltered.forEach((a) => {
      const cat =
        a.type === "app" ? "Aplicativos" :
        a.type === "system" ? "Sistema" :
        (a as { isDir?: boolean }).isDir ? "Pastas" : "Arquivos";
      if (!buckets[cat]) buckets[cat] = [];
      buckets[cat].push(a);
    });

    // Ordem de exibição: Aplicativos → Extensões → Sistema/Pastas/Arquivos → Clipboard
    const g: Record<string, LauncherItem[]> = {};
    // "auto" groups (exact keyword hits) yield to apps whose name starts with
    // the query: typing "sig" must still launch Sigil.
    const appClaimsQuery = !!q && (buckets["Aplicativos"] ?? []).some((a) => a.name.toLowerCase().startsWith(q));
    const autoOnTop = appClaimsQuery ? [] : extActions.auto;
    const autoBelow = appClaimsQuery ? extActions.auto : [];

    if (calc) g[CALC_GROUP[calc.kind]] = [calc];
    for (const grp of [...extActions.top, ...autoOnTop]) g[grp.title] = grp.items.slice(0, maxResults);
    if (buckets["Aplicativos"]) g["Aplicativos"] = buckets["Aplicativos"].slice(0, maxResults);
    if (activeExtEntries.length > 0) g["Extensões"] = activeExtEntries.slice(0, maxResults);
    for (const cat of ["Sistema", "Pastas", "Arquivos"] as const) {
      if (buckets[cat]) g[cat] = buckets[cat].slice(0, maxResults);
    }
    if (clipEntries.length > 0) g["Clipboard"] = clipEntries.slice(0, maxResults);
    for (const grp of [...autoBelow, ...extActions.bottom]) g[grp.title] = grp.items.slice(0, maxResults);
    return g;
  }, [q, calc, extActions, appFiltered, activeExtEntries, clipEntries, maxResults]);

  const allFiltered = useMemo(() => Object.values(groups).flat(), [groups]);

  useEffect(() => setSelected(0), [query]);

  useEffect(() => {
    if (!actionError) return;
    const t = setTimeout(() => setActionError(null), 5000);
    return () => clearTimeout(t);
  }, [actionError]);

  const openApp = (item: LauncherItem) => {
    if (item.type === "action") {
      setActionError(null);
      Promise.resolve()
        .then(() => item.run())
        .catch((e) => {
          console.error("[launcher] action failed:", e);
          setActionError(`Falha: ${e instanceof Error ? e.message : String(e)}`);
        });
      return;
    }
    if (item.type === "extension") {
      if (item.screen) setScreen(item.screen as Parameters<typeof setScreen>[0]);
      return;
    }
    if (item.type === "calculator") {
      invoke("write_clipboard", { text: item.value });
      invoke("hide_window");
      return;
    }
    if (item.type === "clipboard") {
      invoke("write_clipboard", { text: item.content });
      invoke("hide_window");
      return;
    }
    const exec = item.type === "file" ? item.path : (item as { exec: string }).exec;
    invoke("launch_app", { id: item.id, exec });
    invoke("hide_window");
  };

  const handleKey = useLauncherKeys({
    filtered: allFiltered,
    selected,
    setSelected,
    openApp,
  });

  const itemPy = compact ? "py-1" : "py-2";
  const iconSize = compact ? 26 : 32;

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="flex items-center gap-3 px-4 h-14 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <Search size={15} className="text-zinc-500 shrink-0" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Buscar apps, arquivos, ações..."
          className="flex-1 bg-transparent text-sm text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-500 outline-none caret-[var(--accent-color)]"
        />
        {query && (
          <button
            onClick={() => setQuery("")}
            className="text-zinc-500 hover:text-zinc-300 transition-colors"
          >
            <X size={14} />
          </button>
        )}
        <Kbd>⌘K</Kbd>
      </div>

      <div className="flex-1 overflow-y-auto pb-2">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <span className="text-sm text-zinc-600 animate-pulse">Carregando apps...</span>
          </div>
        ) : allFiltered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-zinc-600">
            <Search size={24} />
            <span className="text-sm">
              Sem resultados para <em>"{query}"</em>
            </span>
          </div>
        ) : (
          Object.entries(groups).map(([cat, items]) => (
            <div key={cat}>
              <div className="px-4 pt-3 pb-1 text-[10px] font-semibold tracking-widest uppercase text-zinc-600 font-mono">
                {cat}
              </div>
              {items.map((item) => {
                const idx = allFiltered.indexOf(item);
                const sel = idx === selected;
                const subtitle =
                  item.type === "extension"
                    ? item.desc
                    : item.type === "action"
                    ? item.subtitle ?? null
                    : "description" in item
                    ? item.description
                    : null;

                if (item.type === "calculator") {
                  return (
                    <div
                      key={item.id}
                      ref={sel ? selectedRef : null}
                      onMouseEnter={() => setSelected(idx)}
                      onClick={() => openApp(item)}
                      className={cn(
                        "mx-3 my-1 flex items-center gap-4 rounded-lg px-4 py-3 cursor-default border transition-all duration-75",
                        sel
                          ? "bg-[var(--accent-dim)] border-[var(--accent-color)]"
                          : "border-zinc-200 dark:border-zinc-800"
                      )}
                    >
                      <div className="flex-1 min-w-0 text-right text-sm text-zinc-500 font-mono truncate">
                        {item.expression}
                      </div>
                      <span className="text-zinc-500">=</span>
                      <div className="flex-1 min-w-0 flex items-center gap-3">
                        {item.color && (
                          <div
                            data-testid="calc-swatch"
                            className="shrink-0 w-8 h-8 rounded-md border border-zinc-300 dark:border-zinc-700"
                            style={{ background: item.color }}
                          />
                        )}
                        <div className="min-w-0">
                          <div
                            className={cn(
                              "text-xl font-semibold font-mono truncate",
                              sel ? "text-[var(--accent-color)]" : "text-zinc-800 dark:text-zinc-100"
                            )}
                          >
                            {item.value}
                          </div>
                          {item.detail && (
                            <div className="text-[11px] text-zinc-500 truncate">{item.detail}</div>
                          )}
                        </div>
                      </div>
                      {sel && <span className="text-[10px] text-zinc-500 shrink-0">↵ copiar</span>}
                    </div>
                  );
                }

                return (
                  <div
                    key={item.id}
                    ref={sel ? selectedRef : null}
                    onMouseEnter={() => setSelected(idx)}
                    onClick={() => openApp(item)}
                    className={cn(
                      "flex items-center gap-3 px-4 cursor-default transition-all duration-75 border-l-2",
                      itemPy,
                      sel
                        ? "bg-[var(--accent-dim)] border-l-[var(--accent-color)]"
                        : "border-l-transparent"
                    )}
                  >
                    {item.type === "action" ? (
                      <div
                        className="shrink-0 flex items-center justify-center rounded-lg bg-zinc-200 dark:bg-zinc-800 text-base"
                        style={{ width: iconSize, height: iconSize }}
                      >
                        {item.icon}
                      </div>
                    ) : item.type === "extension" ? (
                      <div
                        className="shrink-0 flex items-center justify-center rounded-lg text-lg"
                        style={{ width: iconSize, height: iconSize, background: item.color + "20" }}
                      >
                        {item.emoji}
                      </div>
                    ) : item.type === "clipboard" ? (
                      <div
                        className="shrink-0 flex items-center justify-center rounded-lg bg-zinc-200 dark:bg-zinc-800 text-sm"
                        style={{ width: iconSize, height: iconSize }}
                      >
                        📋
                      </div>
                    ) : item.type === "system" ? (
                      <div
                        className="shrink-0 flex items-center justify-center rounded-lg bg-zinc-200 dark:bg-zinc-800 text-sm"
                        style={{ width: iconSize, height: iconSize }}
                      >
                        {SYSTEM_ICONS[item.id] ?? "⚙️"}
                      </div>
                    ) : (
                      showIcons && <AppIcon app={item} size={iconSize} />
                    )}

                    <div className="flex-1 min-w-0">
                      <div
                        className={cn(
                          "text-sm font-medium truncate",
                          sel
                            ? "text-[var(--accent-color)]"
                            : "text-zinc-600 dark:text-zinc-100"
                        )}
                      >
                        {item.name}
                      </div>
                      {!compact && subtitle && (
                        <div className="text-xs text-zinc-500 truncate mt-0.5">
                          {subtitle}
                        </div>
                      )}
                    </div>
                    {sel && <ChevronRight size={14} className="text-zinc-600 shrink-0" />}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      <div className="h-9 border-t border-zinc-200 dark:border-zinc-800 flex items-center px-4 gap-4 shrink-0">
        {(
          [["↑↓", "navegar"], ["↵", "abrir"], ["Esc", "limpar"]] as const
        ).map(([k, l]) => (
          <div key={k} className="flex items-center gap-1.5">
            <Kbd>{k}</Kbd>
            <span className="text-[10px] text-zinc-600">{l}</span>
          </div>
        ))}
        <div className="flex-1" />
        {actionError && (
          <span role="alert" className="text-[10px] text-red-500 truncate max-w-[50%]">
            {actionError}
          </span>
        )}
        <span className="text-[10px] text-zinc-600 font-mono">
          {allFiltered.length} resultados
        </span>
      </div>
    </div>
  );
}
