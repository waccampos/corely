import { useEffect, useMemo, useRef, useState } from "react";
import { SearchBar } from "@/components/SearchBar";
import { SectionLabel } from "@/components/ui/field";
import { useApp } from "@/context/AppContext";
import { useExtensionActions } from "@/extensions/useExtensionActions";
import { Search } from "@/icons";
import { hideWindow } from "@/lib/api";
import { fold } from "@/lib/text";
import { noteUserActivity } from "@/screens/scripts/lib.scripts";
import { CalculatorCard } from "./components/CalculatorCard";
import { LauncherFooter } from "./components/LauncherFooter";
import { ResultRow } from "./components/ResultRow";
import { buildGroups, matchApps, matchClipboard, matchExtensions } from "./groups";
import { useApps } from "./useApps";
import { useCalculator } from "./useCalculator";
import { useClipboardHistory } from "./useClipboardHistory";
import { useFileSearch } from "./useFileSearch";
import { useLauncherKeys } from "./useLauncherKeys";
import { useRunItem } from "./useRunItem";

export function LauncherScreen() {
  const { compact, showIcons, exts, fileSearch, maxResults } = useApp();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);

  const { apps, loading } = useApps();
  const files = useFileSearch(query, fileSearch);
  const clipHistory = useClipboardHistory();
  const calc = useCalculator(query);
  const actions = useExtensionActions(query);
  const { run, error, running, confirming } = useRunItem({ query, setQuery, selected });

  const q = fold(query);
  const matchedApps = useMemo(() => matchApps(q, apps), [q, apps]);
  const groups = useMemo(
    () =>
      buildGroups({
        q,
        calc,
        actions,
        apps: q ? [...matchedApps, ...files] : matchedApps,
        extensions: matchExtensions(q, exts),
        clipboard: matchClipboard(q, clipHistory),
        maxResults,
      }),
    [q, calc, actions, matchedApps, files, exts, clipHistory, maxResults],
  );
  const results = useMemo(() => Object.values(groups).flat(), [groups]);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useEffect(() => {
    // Setting the selection forces WebKitGTK to commit native input state
    // after programmatic focus, so the first keypress isn't swallowed.
    const focusInput = (selectAll: boolean) => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(selectAll ? 0 : el.value.length, el.value.length);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => focusInput(false)));
    // Summoned again: leftover text from the last use is selected, so typing
    // replaces it instead of being glued to it.
    const onWindowFocus = () => focusInput(true);
    window.addEventListener("focus", onWindowFocus);
    return () => window.removeEventListener("focus", onWindowFocus);
  }, []);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (query.trim().length > 0) {
        setQuery("");
      } else {
        hideWindow();
      }
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [query]);

  useEffect(() => {
    setSelected(0);
    noteUserActivity();
  }, [query]);

  const handleKey = useLauncherKeys({ filtered: results, selected, setSelected, openApp: run });

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <SearchBar
        ref={inputRef}
        value={query}
        onValueChange={setQuery}
        onKeyDown={handleKey}
        placeholder="Buscar apps, arquivos, ações..."
      />

      <div className="flex-1 overflow-y-auto pb-2">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <span className="text-sm text-zinc-600 animate-pulse">Carregando apps...</span>
          </div>
        ) : results.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-zinc-600">
            <Search size={24} />
            <span className="text-sm">
              Sem resultados para <em>"{query}"</em>
            </span>
          </div>
        ) : (
          Object.entries(groups).map(([title, items]) => (
            <div key={title}>
              <SectionLabel className="px-4 pt-3 pb-1 mb-0 text-zinc-600">{title}</SectionLabel>
              {items.map((item) => {
                const idx = results.indexOf(item);
                const row = {
                  selected: idx === selected,
                  onHover: () => setSelected(idx),
                  onRun: () => run(item),
                  ref: idx === selected ? selectedRef : null,
                };
                return item.type === "calculator" ? (
                  <CalculatorCard key={item.id} item={item} {...row} />
                ) : (
                  <ResultRow
                    key={item.id}
                    item={item}
                    confirming={confirming === item.id}
                    compact={compact}
                    showIcons={showIcons}
                    {...row}
                  />
                );
              })}
            </div>
          ))
        )}
      </div>

      <LauncherFooter
        item={results[selected]}
        confirming={confirming !== null}
        hasQuery={query !== ""}
        running={running}
        error={error}
        count={results.length}
      />
    </div>
  );
}
