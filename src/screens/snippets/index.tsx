import { useEffect, useMemo, useRef, useState } from "react";
import { useExpiringState } from "@/hooks/useExpiringState";
import { useCopy } from "@/hooks/useCopy";
import { Kbd } from "@/components/ui/kbd";
import { GhostButton, SearchField } from "@/components/ui/field";
import { KeyHints } from "@/components/KeyHints";
import { useUndoKey } from "@/components/UndoBar";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { useListNavigation } from "@/hooks/useListNavigation";
import { rowClass } from "@/lib/navigation";
import { Plus } from "@/icons";
import { normalizeKeyword } from "@/lib/text";
import { cn } from "@/lib/utils";
import { renderSnippet, useSnippets } from "./useSnippetActions";
import { SnippetEditor } from "./components/SnippetEditor";
import type { Draft, Snippet } from "./lib.snippets";
import { preview, validateSnippet } from "./lib.snippets";

const EMPTY: Draft = { keyword: "", name: "", content: "" };

/** Row of the snippet that hasn't been saved yet. */
const NEW = "new";

const toDraft = (s: Snippet | null | undefined): Draft =>
  s ? { keyword: s.keyword, name: s.name, content: s.content } : EMPTY;

/**
 * Unsaved edits, kept when the screen is left (Esc, another extension) so
 * they are still there when the user comes back.
 */
let pendingDraft: { selectedId: string | null; draft: Draft } | null = null;

/** Forgets the unsaved draft (tests start from a clean slate). */
export function discardSnippetDraft() {
  pendingDraft = null;
}

export function SnippetsScreen() {
  const [snippets, setSnippets] = useSnippets();
  const restored =
    pendingDraft &&
    (pendingDraft.selectedId === null || snippets.some((s) => s.id === pendingDraft!.selectedId))
      ? pendingDraft
      : null;
  const [selectedId, setSelectedId] = useState<string | null>(
    restored ? restored.selectedId : (snippets[0]?.id ?? null),
  );
  const [draft, setDraft] = useState<Draft>(() => restored?.draft ?? toDraft(snippets[0]));
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { copyText, copied } = useCopy();

  /** Just saved: stays listed even if it no longer matches the filter. */
  const [keepId, setKeepId] = useState<string | null>(null);
  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return snippets;
    return snippets.filter(
      (s) =>
        s.id === keepId ||
        s.keyword.includes(f) ||
        s.name.toLowerCase().includes(f) ||
        s.content.toLowerCase().includes(f),
    );
  }, [snippets, filter, keepId]);

  const current = snippets.find((s) => s.id === selectedId);
  const dirty = current
    ? draft.name !== current.name || draft.keyword !== current.keyword || draft.content !== current.content
    : draft.name !== "" || draft.keyword !== "" || draft.content !== "";

  useEffect(() => {
    pendingDraft = dirty ? { selectedId, draft } : null;
  }, [dirty, selectedId, draft]);

  // Marking only previews: `selectedId` and `draft` stay with the snippet
  // being edited until the user enters another one.
  const editingRow = selectedId ?? NEW;
  const rows = useMemo(
    () => [
      ...(selectedId === null && !filter ? [{ id: NEW, snippet: null }] : []),
      ...visible.map((snippet) => ({ id: snippet.id, snippet })),
    ],
    [selectedId, filter, visible],
  );
  const nav = useListNavigation({
    items: rows,
    getId: (row) => row.id,
    initialId: editingRow,
    query: filter,
    setQuery: setFilter,
    // Marking opens the preview: it can't follow a mouse just passing by.
    hover: false,
    onEnter: () => void copyShown(),
    onRight: () => {
      enterEditing();
      nameRef.current?.focus();
    },
  });
  const previewed = nav.selected && nav.selected.id !== editingRow ? nav.selected.snippet : null;
  const shown = previewed ? toDraft(previewed) : draft;
  const nameRef = useRef<HTMLInputElement>(null);
  const { panelProps } = useFocusNavigation({ onLeft: nav.focusHome, onEscape: nav.focusHome });

  const copyShown = async () => {
    if (shown.content) copyText(await renderSnippet(shown));
  };

  /** Starts editing the marked snippet, or stays where the draft needs a fix. */
  const enterEditing = () => {
    if (previewed) select(previewed);
  };

  const create = () => {
    setFilter("");
    if (selectedId === null) nav.select(NEW);
    else select(null);
    nameRef.current?.focus();
  };

  useUnsavedWork(dirty);

  /** Shows `snippet` in the editor (null: a blank one), dropping the draft. */
  const open = (snippet: Snippet | null) => {
    setSelectedId(snippet?.id ?? null);
    setDraft(toDraft(snippet));
    setError(null);
    setSaved(false);
    nav.select(snippet?.id ?? NEW);
  };

  const edit = (changes: Partial<Draft>) => {
    setDraft((prev) => ({ ...prev, ...changes }));
    setSaved(false);
  };

  /** Switching away saves pending edits; invalid edits block the switch. */
  const select = (s: Snippet | null) => {
    if ((s?.id === selectedId && s !== null) || (dirty && !save())) {
      nav.select(editingRow);
      return;
    }
    open(s);
  };

  function save(): boolean {
    const problem = validateSnippet(draft, snippets, selectedId ?? undefined);
    if (problem) {
      setError(problem);
      return false;
    }
    const clean: Draft = {
      keyword: normalizeKeyword(draft.keyword),
      name: draft.name.trim(),
      content: draft.content,
    };
    if (selectedId) {
      setSnippets((prev) => prev.map((s) => (s.id === selectedId ? { ...s, ...clean } : s)));
      setKeepId(selectedId);
    } else {
      const id = `snippet-${Date.now()}`;
      setSnippets((prev) => [...prev, { id, ...clean }]);
      setSelectedId(id);
      nav.select(id);
    }
    setDraft(clean);
    setError(null);
    setSaved(true);
    return true;
  }

  /** Last deleted snippet, offered back with "Desfazer" for a few seconds. */
  const [undo, setUndo] = useExpiringState<{ snippet: Snippet; index: number }>(6000);

  const restore = () => {
    if (!undo) return;
    const { snippet, index } = undo;
    setSnippets((prev) =>
      prev.some((s) => s.id === snippet.id) ? prev : [...prev.slice(0, index), snippet, ...prev.slice(index)],
    );
    open(snippet);
    setUndo(null);
  };

  useUndoKey(undo !== null, restore);

  const remove = () => {
    const id = previewed?.id ?? selectedId;
    const index = snippets.findIndex((s) => s.id === id);
    if (index < 0) return;
    setUndo({ snippet: snippets[index], index });
    const rest = snippets.filter((s) => s.id !== id);
    setSnippets(rest);
    // Deleting discards its draft: don't route through select()'s auto-save.
    if (id === selectedId) open(rest[index] ?? rest[index - 1] ?? null);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-1 overflow-hidden">
        {/* List */}
        <div className="w-64 border-r border-zinc-200 dark:border-zinc-800 flex flex-col shrink-0">
          <div className="p-3 flex gap-2 border-b border-zinc-200 dark:border-zinc-800">
            <SearchField
              wrapperClassName="flex-1"
              {...nav.homeProps}
              aria-label="Filtrar snippets"
              placeholder="Filtrar…"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setKeepId(null);
              }}
              className="h-8 text-xs"
            />
            <GhostButton aria-label="Novo snippet" onClick={create}>
              <Plus size={13} />
            </GhostButton>
          </div>
          <div className="flex-1 overflow-y-auto py-1">
            {visible.length === 0 && (
              <div className="text-xs text-zinc-500 text-center mt-6">Nenhum snippet.</div>
            )}
            {rows.map((row) => (
              <button
                key={row.id}
                {...nav.rowProps(row)}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (row.snippet ? select(row.snippet) : nav.select(NEW))}
                className={cn(
                  "w-full text-left px-3 py-2 transition-colors",
                  rowClass(row.id === nav.selectedId),
                )}
              >
                {row.snippet ? (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate flex-1">
                        {row.snippet.name}
                      </span>
                      <Kbd>{row.snippet.keyword}</Kbd>
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                      {preview(row.snippet.content, 40)}
                    </div>
                  </>
                ) : (
                  <span className="text-sm italic text-zinc-500">Rascunho novo</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <SnippetEditor
          draft={shown}
          isNew={!previewed && selectedId === null}
          previewing={previewed !== null}
          saved={saved && !previewed}
          copied={copied}
          error={previewed ? null : error}
          removedName={undo && (undo.snippet.name || undo.snippet.keyword)}
          panelProps={panelProps}
          nameRef={nameRef}
          onEnterEditing={enterEditing}
          onEdit={edit}
          onSave={save}
          onCopy={() => void copyShown()}
          onRemove={remove}
          onRestore={restore}
        />
      </div>
      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["↵", "copiar resultado"],
          ["→", "editar"],
          ["Ctrl+↵", "salvar"],
          ["Esc", "voltar"],
        ]}
      />
    </div>
  );
}
