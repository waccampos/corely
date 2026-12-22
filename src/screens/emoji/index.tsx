import { useMemo, useState } from "react";
import { KeyHints } from "@/components/KeyHints";
import { useCopy } from "@/hooks/useCopy";
import { useListNavigation } from "@/hooks/useListNavigation";
import { cn } from "@/lib/utils";
import { SectionLabel, SearchField } from "@/components/ui/field";
import type { Emoji } from "./lib.emoji";
import { searchEmojis } from "./lib.emoji";
import { copyEmoji, loadRecent, rememberEmoji, useEmojiIndex } from "./useEmojiActions";

const GRID_LIMIT = 240;
/** Fixed, so ↑ and ↓ know what is above and below. */
const COLUMNS = 19;

export function EmojiScreen() {
  const { list, failed } = useEmojiIndex(true);
  const [filter, setFilter] = useState("");
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const { copyText, copiedText } = useCopy();

  const results = useMemo(() => (list ? searchEmojis(list, filter, GRID_LIMIT) : []), [list, filter]);
  const recentEmojis = useMemo(
    () =>
      list && !filter
        ? recent.map((r) => list.find((e) => e.emoji === r)).filter((e): e is Emoji => !!e)
        : [],
    [list, filter, recent],
  );

  // Clicking or Ctrl+Enter copies and keeps the screen open, so several can be picked.
  const pick = (e: Emoji) => {
    rememberEmoji(e.emoji);
    setRecent(loadRecent());
    copyText(e.emoji);
  };

  const [copyError, setCopyError] = useState<string | null>(null);
  // The same emoji can be in both grids: each cell has its own id.
  const cells = useMemo(
    () => [
      ...recentEmojis.map((emoji) => ({ id: `recent-${emoji.emoji}`, emoji })),
      ...results.map((emoji) => ({ id: emoji.emoji, emoji })),
    ],
    [recentEmojis, results],
  );

  const nav = useListNavigation({
    items: cells,
    getId: (c) => c.id,
    query: filter,
    setQuery: setFilter,
    cols: COLUMNS,
    sections: [recentEmojis.length, results.length],
    onEnter: ({ emoji }, _, e) => {
      if (e.ctrlKey) pick(emoji);
      else copyEmoji(emoji.emoji).catch((err) => setCopyError(`Falha ao copiar: ${String(err)}`));
    },
  });
  const preview = nav.selected?.emoji;

  const grid = (from: number, to: number) => (
    <div className="grid" style={{ gridTemplateColumns: `repeat(${COLUMNS}, 2.5rem)` }}>
      {cells.slice(from, to).map((c, i) => (
        <button
          key={c.id}
          {...nav.rowProps(c, from + i)}
          tabIndex={-1}
          title={c.emoji.label}
          aria-label={c.emoji.label}
          // The focus stays in the filter, where the arrows start from.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pick(c.emoji)}
          className={cn(
            "w-10 h-10 flex items-center justify-center rounded-lg text-2xl transition-colors",
            c.id === nav.selectedId && "bg-[var(--accent-dim)] ring-2 ring-inset ring-[var(--accent-color)]",
          )}
        >
          {c.emoji.emoji}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <SearchField
          {...nav.homeProps}
          aria-label="Buscar emoji"
          placeholder="Buscar emoji em português ou inglês…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {failed && (
          <div className="text-sm text-red-500 text-center mt-10">Não foi possível carregar os emojis.</div>
        )}
        {!list && !failed && (
          <div className="text-sm text-zinc-500 text-center mt-10 animate-pulse">Carregando emojis…</div>
        )}
        {recentEmojis.length > 0 && (
          <>
            <SectionLabel className="mb-1">Recentes</SectionLabel>
            <div className="mb-3">{grid(0, recentEmojis.length)}</div>
            <SectionLabel className="mb-1">Todos</SectionLabel>
          </>
        )}
        {list && results.length === 0 && (
          <div className="text-sm text-zinc-500 text-center mt-10">Nenhum emoji para "{filter}".</div>
        )}
        {grid(recentEmojis.length, cells.length)}
      </div>

      <div className="h-11 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-3 px-4 shrink-0">
        {preview && (
          <>
            <span className="text-2xl">{preview.emoji}</span>
            <div className="min-w-0 flex-1">
              <div
                data-testid="emoji-name"
                className="text-xs font-medium text-zinc-800 dark:text-zinc-100 truncate"
              >
                {preview.label}
              </div>
              <div className="text-[10px] text-zinc-500 truncate">{preview.labelEn}</div>
            </div>
          </>
        )}
        {copyError ? (
          <span role="alert" className="text-[10px] text-red-500 shrink-0">
            {copyError}
          </span>
        ) : (
          <span className="text-[10px] text-[var(--accent-color)] shrink-0">
            {copiedText ? `${copiedText} copiado!` : ""}
          </span>
        )}
      </div>
      <KeyHints
        keys={[
          ["↑↓←→", "navegar"],
          ["↵", "copiar e fechar"],
          ["Ctrl+↵", "copiar e continuar"],
          ["Esc", filter ? "limpar" : "voltar"],
        ]}
      />
    </div>
  );
}
