import { normalizeKeyword } from "@/lib/text";
import { useRef, useState } from "react";
import { KeyHints } from "@/components/KeyHints";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { useFocusNavigation } from "@/hooks/useFocusNavigation";
import { useListNavigation } from "@/hooks/useListNavigation";
import { rowClass } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useExpiringState } from "@/hooks/useExpiringState";
import { UndoBar } from "@/components/UndoBar";
import { Kbd } from "@/components/ui/kbd";
import { GhostButton, PrimaryButton, SectionLabel, TextField } from "@/components/ui/field";
import { Plus, Trash2, RotateCcw, ChevronRight, Pencil } from "@/icons";
import { openAndHide, useQuicklinks } from "./useQuicklinkActions";
import type { Quicklink } from "./lib.quicklinks";
import { DEFAULT_QUICKLINKS, buildUrl, validateQuicklink } from "./lib.quicklinks";

const EMPTY = { keyword: "", name: "", url: "" };

export function QuicklinksScreen() {
  const [links, setLinks] = useQuicklinks();
  const [draft, setDraft] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  // Restoring defaults wipes custom links: require a second click.
  const [confirmReset, setConfirmReset] = useExpiringState<true>(3000);

  /** Quicklink being edited in the form (null: the form adds a new one). */
  const [editingId, setEditingId] = useState<string | null>(null);

  useUnsavedWork(editingId !== null || Object.values(draft).some((v) => v.trim() !== ""));

  const save = () => {
    // Editing: the link's own keyword isn't a duplicate.
    const problem = validateQuicklink(
      draft,
      links.filter((l) => l.id !== editingId),
    );
    if (problem) {
      setError(problem);
      return;
    }
    const fields = {
      keyword: normalizeKeyword(draft.keyword),
      name: draft.name.trim(),
      url: draft.url.trim(),
    };
    if (editingId) {
      setLinks((prev) => prev.map((l) => (l.id === editingId ? { ...l, ...fields } : l)));
    } else {
      const link: Quicklink = { id: `custom-${Date.now()}`, ...fields };
      setLinks((prev) => [...prev, link]);
    }
    if (editingId) closeForm();
    else cancelEdit();
  };

  const firstField = useRef<HTMLInputElement>(null);

  const startEdit = (link: Quicklink) => {
    setEditingId(link.id);
    setDraft({ keyword: link.keyword, name: link.name, url: link.url });
    setError(null);
    firstField.current?.focus();
    firstField.current?.select();
  };

  const closeForm = () => {
    if (editingId) cancelEdit();
    nav.focusHome();
  };

  const { panelProps } = useFocusNavigation({ onEscape: closeForm });

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(EMPTY);
    setError(null);
  };

  /** Last removed link, offered back with "Desfazer" for a few seconds. */
  const [undo, setUndo] = useExpiringState<{ link: Quicklink; index: number }>(6000);

  const restore = () => {
    if (!undo) return;
    const { link, index } = undo;
    setLinks((prev) =>
      prev.some((l) => l.id === link.id) ? prev : [...prev.slice(0, index), link, ...prev.slice(index)],
    );
    nav.select(link.id);
    setUndo(null);
  };

  const remove = (id: string) => {
    const index = links.findIndex((l) => l.id === id);
    if (index >= 0) setUndo({ link: links[index], index });
    setLinks((prev) => prev.filter((l) => l.id !== id));
    if (id === editingId) cancelEdit();
  };

  const nav = useListNavigation({
    items: links,
    getId: (l) => l.id,
    actions: () => ["open", "edit", "remove"],
    skipFirstAction: true,
    onEnter: (link, action) => {
      if (action === "edit") startEdit(link);
      else if (action === "remove") remove(link.id);
      else void openAndHide(buildUrl(link, ""));
    },
    onEscape: () => {
      if (editingId) cancelEdit();
      return editingId !== null;
    },
  });

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <form
        {...panelProps}
        className="p-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <SectionLabel>{editingId ? "Editar quicklink" : "Novo quicklink"}</SectionLabel>
        <div className="flex gap-2">
          <TextField
            ref={firstField}
            aria-label="Palavra-chave"
            placeholder="kw"
            value={draft.keyword}
            onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
            className="w-20 font-mono"
          />
          <TextField
            aria-label="Nome"
            placeholder="Nome"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="w-40"
          />
          <TextField
            aria-label="URL"
            placeholder="https://site.com/busca?q={query}"
            value={draft.url}
            onChange={(e) => setDraft({ ...draft, url: e.target.value })}
            className="flex-1 font-mono"
          />
          {editingId ? (
            <>
              <PrimaryButton type="submit">Salvar</PrimaryButton>
              <GhostButton type="button" onClick={closeForm}>
                Cancelar
              </GhostButton>
            </>
          ) : (
            <PrimaryButton type="submit">
              <Plus size={13} /> Adicionar
            </PrimaryButton>
          )}
        </div>
        <div className="mt-2 text-[11px] min-h-4">
          {error ? (
            <span role="alert" className="text-red-500">
              {error}
            </span>
          ) : (
            <span className="text-zinc-500">
              Use <code className="font-mono">{"{query}"}</code> onde o termo de busca deve entrar. No
              launcher, digite a palavra-chave e o termo: <code className="font-mono">g gatos</code>.
            </span>
          )}
        </div>
      </form>

      {undo && <UndoBar message={`Quicklink “${undo.link.name}” removido.`} onUndo={restore} />}

      <div {...nav.homeProps} tabIndex={0} className="flex-1 overflow-y-auto py-2 outline-none">
        {links.length === 0 && (
          <div className="text-sm text-zinc-500 text-center mt-10">Nenhum quicklink. Adicione um acima.</div>
        )}
        {links.map((link) => (
          <div
            key={link.id}
            {...nav.rowProps(link)}
            className={cn(
              "group flex items-center gap-3 px-4 py-2",
              rowClass(link.id === nav.selectedId),
              link.id === editingId && "bg-[var(--accent-dim)]",
            )}
          >
            <div className="w-16 shrink-0">
              <Kbd>{link.keyword}</Kbd>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-zinc-800 dark:text-zinc-100 truncate">{link.name}</div>
              <div className="text-xs text-zinc-500 font-mono truncate">{link.url}</div>
            </div>
            <GhostButton
              {...nav.actionProps(link, "open")}
              aria-label={`Abrir ${link.name}`}
              onClick={() => openAndHide(buildUrl(link, ""))}
            >
              <ChevronRight size={13} />
            </GhostButton>
            <GhostButton
              {...nav.actionProps(link, "edit")}
              aria-label={`Editar ${link.name}`}
              onClick={() => startEdit(link)}
            >
              <Pencil size={13} />
            </GhostButton>
            <GhostButton
              {...nav.actionProps(link, "remove")}
              aria-label={`Remover ${link.name}`}
              onClick={() => remove(link.id)}
            >
              <Trash2 size={13} />
            </GhostButton>
          </div>
        ))}
      </div>

      <KeyHints
        keys={[
          ["↑↓", "navegar"],
          ["→", "ações"],
          ["↵", nav.action === "edit" ? "editar" : nav.action === "remove" ? "remover" : "abrir"],
          ["Esc", editingId ? "cancelar" : "voltar"],
        ]}
      >
        <span className="font-mono">{links.length} quicklinks</span>
        <GhostButton
          onClick={() => {
            if (!confirmReset) {
              setConfirmReset(true);
              return;
            }
            setLinks(DEFAULT_QUICKLINKS);
            setConfirmReset(null);
          }}
          className={confirmReset ? "text-red-500 hover:text-red-500" : undefined}
        >
          <RotateCcw size={12} />{" "}
          {confirmReset ? "Clique de novo para apagar os personalizados" : "Restaurar padrões"}
        </GhostButton>
      </KeyHints>
    </div>
  );
}
