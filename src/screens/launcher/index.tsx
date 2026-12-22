import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SearchBar } from "@/components/SearchBar";
import { SectionLabel } from "@/components/ui/field";
import { useApp } from "@/context/AppContext";
import { useListNavigation } from "@/hooks/useListNavigation";
import { useTauriEvent } from "@/hooks/useTauriEvent";
import { useExtensionActions } from "@/extensions/useExtensionActions";
import { Search } from "@/icons";
import { hideWindow } from "@/lib/api";
import { fold } from "@/lib/text";
import { noteUserActivity } from "@/screens/scripts/lib.scripts";
import { AnswerCard } from "./components/AnswerCard";
import { LauncherFooter } from "./components/LauncherFooter";
import { ResultRow } from "./components/ResultRow";
import { buildGroups, matchApps, matchClipboard, matchExtensions } from "./groups";
import { useApps } from "./useApps";
import { useAnswer } from "./useAnswer";
import { useClipboardHistory } from "./useClipboardHistory";
import { useFileSearch } from "./useFileSearch";
import { useRunItem } from "./useRunItem";

export function LauncherScreen() {
  const { compact, showIcons, exts, fileSearch, maxResults } = useApp();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const { apps, loading } = useApps();
  const files = useFileSearch(query, fileSearch);
  const clipHistory = useClipboardHistory();
  const answer = useAnswer(query);
  const actions = useExtensionActions(query);

  const q = fold(query);
  const matchedApps = useMemo(() => matchApps(q, apps), [q, apps]);
  const groups = useMemo(
    () =>
      buildGroups({
        q,
        answer,
        actions,
        apps: q ? [...matchedApps, ...files] : matchedApps,
        extensions: matchExtensions(q, exts),
        clipboard: matchClipboard(q, clipHistory),
        maxResults,
      }),
    [q, answer, actions, matchedApps, files, exts, clipHistory, maxResults],
  );
  // Different kinds of item can share an id: the group tells them apart.
  const results = useMemo(
    () =>
      Object.entries(groups).flatMap(([title, items]) =>
        items.map((item) => ({ key: `${title}/${item.id}`, item })),
      ),
    [groups],
  );

  const nav = useListNavigation({
    items: results,
    getId: (r) => r.key,
    query,
    setQuery,
    onEnter: ({ item }) => run(item),
  });
  const { run, error, running, confirming } = useRunItem({ query, setQuery, selectedId: nav.selectedId });
  const { select } = nav;
  useTauriEvent(
    "corely://opened",
    useCallback(() => select(null), [select]),
  );
  const { ref: homeRef, ...homeProps } = nav.homeProps;
  const setInput = useCallback(
    (el: HTMLInputElement | null) => {
      inputRef.current = el;
      homeRef(el);
    },
    [homeRef],
  );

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
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      hideWindow();
    };
    window.addEventListener("keydown", closeOnEsc);
    return () => window.removeEventListener("keydown", closeOnEsc);
  }, []);

  useEffect(() => noteUserActivity(), [query]);

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <SearchBar
        {...homeProps}
        ref={setInput}
        value={query}
        onValueChange={setQuery}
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
                const i = results.findIndex((r) => r.item === item);
                const row = {
                  selected: results[i].key === nav.selectedId,
                  rowProps: nav.rowProps(results[i], i),
                  onRun: () => run(item),
                };
                return item.type === "answer" ? (
                  <AnswerCard key={item.id} item={item} {...row} />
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
        item={nav.selected?.item}
        confirming={confirming !== null}
        hasQuery={query !== ""}
        running={running}
        error={error}
        count={results.length}
      />
    </div>
  );
}
