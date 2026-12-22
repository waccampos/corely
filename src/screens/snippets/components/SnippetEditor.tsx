import type { Ref } from "react";
import { useRef } from "react";
import { GhostButton, PrimaryButton, SectionLabel, TextArea, TextField } from "@/components/ui/field";
import type { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { Check, Copy, Trash2 } from "@/icons";
import type { Draft } from "../lib.snippets";
import { PLACEHOLDERS } from "../lib.snippets";

interface SnippetEditorProps {
  draft: Draft;
  isNew: boolean;
  /** Only looking at it: the draft being edited is another one. */
  previewing: boolean;
  saved: boolean;
  copied: boolean;
  error: string | null;
  /** Name of the snippet that can still be brought back. */
  removedName: string | null;
  panelProps: ReturnType<typeof useFocusNavigation>["panelProps"];
  nameRef: Ref<HTMLInputElement>;
  onEnterEditing: () => void;
  onEdit: (changes: Partial<Draft>) => void;
  onSave: () => void;
  onCopy: () => void;
  onRemove: () => void;
  onRestore: () => void;
}

/** Form with the marked snippet: a preview until the focus enters it. */
export function SnippetEditor({
  draft,
  isNew,
  previewing,
  saved,
  copied,
  error,
  removedName,
  panelProps,
  nameRef,
  onEnterEditing,
  onEdit,
  onSave,
  onCopy,
  onRemove,
  onRestore,
}: SnippetEditorProps) {
  const contentRef = useRef<HTMLTextAreaElement>(null);

  /** Inserts at the cursor (replacing a selection), like typing would. */
  const insertPlaceholder = (token: string) => {
    const el = contentRef.current;
    const content = draft.content;
    const start = el ? el.selectionStart : content.length;
    const end = el ? el.selectionEnd : content.length;
    onEdit({ content: content.slice(0, start) + token + content.slice(end) });
    // Put the cursor right after the inserted token.
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <form
      {...panelProps}
      className="flex-1 flex flex-col p-4 gap-3 min-w-0 overflow-y-auto"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      onFocus={(e) => {
        panelProps.onFocus(e);
        if (previewing) onEnterEditing();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.ctrlKey) {
          e.preventDefault();
          if (!e.repeat) onSave();
          return;
        }
        panelProps.onKeyDown(e);
      }}
    >
      <SectionLabel>{isNew ? "Novo snippet" : "Editar snippet"}</SectionLabel>
      <div className="flex gap-2">
        <TextField
          ref={nameRef}
          aria-label="Nome"
          placeholder="Nome"
          value={draft.name}
          readOnly={previewing}
          onChange={(e) => onEdit({ name: e.target.value })}
          className="flex-1"
        />
        <TextField
          aria-label="Palavra-chave"
          placeholder="palavra-chave"
          value={draft.keyword}
          readOnly={previewing}
          onChange={(e) => onEdit({ keyword: e.target.value })}
          className="w-36 font-mono"
        />
      </div>
      <TextArea
        ref={contentRef}
        aria-label="Conteúdo"
        placeholder="Texto do snippet…"
        value={draft.content}
        readOnly={previewing}
        onChange={(e) => onEdit({ content: e.target.value })}
        className="flex-1 min-h-32"
      />
      <div data-nav-row className="flex flex-wrap gap-1.5">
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
      <div data-nav-row className="flex items-center gap-2">
        <PrimaryButton type="submit">
          {saved ? (
            <>
              <Check size={13} /> Salvo
            </>
          ) : (
            "Salvar"
          )}
        </PrimaryButton>
        <GhostButton type="button" disabled={!draft.content} onClick={onCopy}>
          {copied ? <Check size={12} /> : <Copy size={12} />} Copiar resultado
        </GhostButton>
        <div className="flex-1" />
        {!isNew && (
          <GhostButton
            type="button"
            aria-label="Excluir snippet"
            onClick={onRemove}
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
        ) : removedName !== null ? (
          <span role="status" className="text-zinc-500">
            Snippet “{removedName}” excluído.{" "}
            <button
              type="button"
              onClick={onRestore}
              className="font-semibold text-[var(--accent-color)] hover:underline"
            >
              Desfazer
            </button>{" "}
            (Ctrl+Z)
          </span>
        ) : (
          <span className="text-zinc-500">
            No launcher, digite a palavra-chave ou o nome e tecle Enter para copiar.
          </span>
        )}
      </div>
    </form>
  );
}
