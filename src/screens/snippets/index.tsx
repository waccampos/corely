import { useEffect, useMemo, useRef, useState } from "react";
import { useCopy } from "@/hooks/useCopy";
import { Kbd } from "@/components/ui/kbd";
import { GhostButton, PrimaryButton, SectionLabel, TextArea, TextField } from "@/components/ui/field";
import { Plus, Trash2, Copy, Check, Search } from "@/icons";
import { cn } from "@/common/utils";
import { renderSnippet, useSnippets } from "./useSnippetActions";
import type { Snippet } from "./lib.snippets";
import { PLACEHOLDERS, normalizeKeyword, preview, validateSnippet } from "./lib.snippets";

type Draft = Omit<Snippet, "id">;
const EMPTY: Draft = { keyword: "", name: "", content: "" };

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
  const [draft, setDraft] = useState<Draft>(() => {
    if (restored) return restored.draft;
    const first = snippets[0];
    return first ? { keyword: first.keyword, name: first.name, content: first.content } : EMPTY;
  });
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { copyText, copied } = useCopy();

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return snippets;
    return snippets.filter(
      (s) => s.keyword.includes(f) || s.name.toLowerCase().includes(f) || s.content.toLowerCase().includes(f),
    );
  }, [snippets, filter]);

  const current = snippets.find((s) => s.id === selectedId);
  const dirty = current
    ? draft.name !== current.name || draft.keyword !== current.keyword || draft.content !== current.content
    : draft.name !== "" || draft.keyword !== "" || draft.content !== "";

  useEffect(() => {
    pendingDraft = dirty ? { selectedId, draft } : null;
  }, [dirty, selectedId, draft]);

  /** Switching away saves pending edits; invalid edits block the switch. */
  const select = (s: Snippet | null) => {
    if (s?.id === selectedId && s !== null) return;
    if (dirty && !save()) return;
    setSelectedId(s?.id ?? null);
    setDraft(s ? { keyword: s.keyword, name: s.name, content: s.content } : EMPTY);
    setError(null);
    setSaved(false);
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
    } else {
      const id = `snippet-${Date.now()}`;
      setSnippets((prev) => [...prev, { id, ...clean }]);
      setSelectedId(id);
    }
    setDraft(clean);
    setError(null);
    setSaved(true);
    return true;
  }

  /** Last deleted snippet, offered back with "Desfazer" for a few seconds. */
  const [undo, setUndo] = useState<{ snippet: Snippet; index: number } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  const restore = () => {
    if (!undo) return;
    const { snippet, index } = undo;
    setSnippets((prev) =>
      prev.some((s) => s.id === snippet.id) ? prev : [...prev.slice(0, index), snippet, ...prev.slice(index)],
    );
    setSelectedId(snippet.id);
    setDraft({ keyword: snippet.keyword, name: snippet.name, content: snippet.content });
    setError(null);
    setSaved(false);
    setUndo(null);
  };

  const remove = () => {
    if (!selectedId) return;
    const index = snippets.findIndex((s) => s.id === selectedId);
    if (index >= 0) setUndo({ snippet: snippets[index], index });
    const rest = snippets.filter((s) => s.id !== selectedId);
    setSnippets(rest);
    // Deleting discards the draft: don't route through select()'s auto-save.
    const next = rest[0] ?? null;
    setSelectedId(next?.id ?? null);
    setDraft(next ? { keyword: next.keyword, name: next.name, content: next.content } : EMPTY);
    setError(null);
    setSaved(false);
  };

  const contentRef = useRef<HTMLTextAreaElement>(null);

  /** Inserts at the cursor (replacing a selection), like typing would. */
  const insertPlaceholder = (token: string) => {
    const el = contentRef.current;
    const content = draft.content;
    const start = el ? el.selectionStart : content.length;
    const end = el ? el.selectionEnd : content.length;
    setDraft({ ...draft, content: content.slice(0, start) + token + content.slice(end) });
    setSaved(false);
    // Put the cursor right after the inserted token.
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* List */}
      <div className="w-64 border-r border-zinc-200 dark:border-zinc-800 flex flex-col shrink-0">
        <div className="p-3 flex gap-2 border-b border-zinc-200 dark:border-zinc-800">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <TextField
              aria-label="Filtrar snippets"
              placeholder="Filtrar…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="pl-7 h-8 text-xs"
            />
          </div>
          <GhostButton aria-label="Novo snippet" onClick={() => select(null)}>
            <Plus size={13} />
          </GhostButton>
        </div>
        <div className="flex-1 overflow-y-auto py-1">
          {visible.length === 0 && (
            <div className="text-xs text-zinc-500 text-center mt-6">Nenhum snippet.</div>
          )}
          {visible.map((s) => (
            <button
              key={s.id}
              onClick={() => select(s)}
              className={cn(
                "w-full text-left px-3 py-2 border-l-2 transition-colors",
                s.id === selectedId
                  ? "bg-[var(--accent-dim)] border-l-[var(--accent-color)]"
                  : "border-l-transparent hover:bg-zinc-200/40 dark:hover:bg-zinc-800/40",
              )}
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate flex-1">
                  {s.name}
                </span>
                <Kbd>{s.keyword}</Kbd>
              </div>
              <div className="text-[11px] text-zinc-500 truncate mt-0.5">{preview(s.content, 40)}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Editor */}
      <form
        className="flex-1 flex flex-col p-4 gap-3 min-w-0 overflow-y-auto"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <SectionLabel>{selectedId ? "Editar snippet" : "Novo snippet"}</SectionLabel>
        <div className="flex gap-2">
          <TextField
            aria-label="Nome"
            placeholder="Nome"
            value={draft.name}
            onChange={(e) => {
              setDraft({ ...draft, name: e.target.value });
              setSaved(false);
            }}
            className="flex-1"
          />
          <TextField
            aria-label="Palavra-chave"
            placeholder="palavra-chave"
            value={draft.keyword}
            onChange={(e) => {
              setDraft({ ...draft, keyword: e.target.value });
              setSaved(false);
            }}
            className="w-36 font-mono"
          />
        </div>
        <TextArea
          ref={contentRef}
          aria-label="Conteúdo"
          placeholder="Texto do snippet…"
          value={draft.content}
          onChange={(e) => {
            setDraft({ ...draft, content: e.target.value });
            setSaved(false);
          }}
          className="flex-1 min-h-32"
        />
        <div className="flex flex-wrap gap-1.5">
          {PLACEHOLDERS.map((p) => (
            <button
              type="button"
              key={p.token}
              title={p.description}
              onClick={() => insertPlaceholder(p.token)}
              className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-zinc-300 dark:border-zinc-700 text-zinc-500 hover:text-[var(--accent-color)] hover:border-[var(--accent-border)]"
            >
              {p.token}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <PrimaryButton type="submit">
            {saved ? (
              <>
                <Check size={13} /> Salvo
              </>
            ) : (
              "Salvar"
            )}
          </PrimaryButton>
          <GhostButton
            type="button"
            disabled={!draft.content}
            onClick={async () => copyText(await renderSnippet(draft))}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />} Copiar resultado
          </GhostButton>
          <div className="flex-1" />
          {selectedId && (
            <GhostButton
              type="button"
              aria-label="Excluir snippet"
              onClick={remove}
              className="hover:text-red-500"
            >
              <Trash2 size={12} /> Excluir
            </GhostButton>
          )}
        </div>
        <div className="text-[11px] min-h-4">
          {error ? (
            <span role="alert" className="text-red-500">
              {error}
            </span>
          ) : undo ? (
            <span role="status" className="text-zinc-500">
              Snippet “{undo.snippet.name || undo.snippet.keyword}” excluído.{" "}
              <button
                type="button"
                onClick={restore}
                className="font-semibold text-[var(--accent-color)] hover:underline"
              >
                Desfazer
              </button>
            </span>
          ) : (
            <span className="text-zinc-500">
              No launcher, digite a palavra-chave ou o nome e tecle Enter para copiar.
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
