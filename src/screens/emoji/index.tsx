import { useEffect, useMemo, useState } from "react";
import { useCopy } from "@/hooks/useCopy";
import { TextField } from "@/components/ui/field";
import { Search } from "@/icons";
import type { Emoji } from "./lib.emoji";
import { searchEmojis } from "./lib.emoji";
import { copyEmoji, loadRecent, rememberEmoji, useEmojiIndex } from "./useEmojiActions";

const GRID_LIMIT = 240;

export function EmojiScreen() {
  const { list, failed } = useEmojiIndex(true);
  const [filter, setFilter] = useState("");
  const [hovered, setHovered] = useState<Emoji | null>(null);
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

  useEffect(() => setHovered(null), [filter]);

  // Clicking copies and keeps the screen open, so several can be picked.
  const pick = (e: Emoji) => {
    rememberEmoji(e.emoji);
    setRecent(loadRecent());
    copyText(e.emoji);
  };

  const [copyError, setCopyError] = useState<string | null>(null);
  // What the user sees first: the first recent one when not filtering.
  const firstVisible = recentEmojis[0] ?? results[0] ?? null;
  const preview = hovered ?? firstVisible;

  const cell = (e: Emoji, keyPrefix: string) => (
    <button
      key={`${keyPrefix}${e.emoji}`}
      title={e.label}
      aria-label={e.label}
      onMouseEnter={() => setHovered(e)}
      onClick={() => pick(e)}
      className="w-10 h-10 flex items-center justify-center rounded-lg text-2xl hover:bg-[var(--accent-dim)] transition-colors"
    >
      {e.emoji}
    </button>
  );

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <div className="relative">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <TextField
            autoFocus
            aria-label="Buscar emoji"
            placeholder="Buscar emoji em português ou inglês… (Enter copia o primeiro e fecha)"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing || !firstVisible) return;
              copyEmoji(firstVisible.emoji).catch((err) => setCopyError(`Falha ao copiar: ${String(err)}`));
            }}
            className="pl-7"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3" onMouseLeave={() => setHovered(null)}>
        {failed && (
          <div className="text-sm text-red-500 text-center mt-10">Não foi possível carregar os emojis.</div>
        )}
        {!list && !failed && (
          <div className="text-sm text-zinc-500 text-center mt-10 animate-pulse">Carregando emojis…</div>
        )}
        {recentEmojis.length > 0 && (
          <>
            <div className="text-[10px] font-semibold tracking-widest uppercase text-zinc-500 font-mono mb-1">
              Recentes
            </div>
            <div className="flex flex-wrap mb-3">{recentEmojis.map((e) => cell(e, "r-"))}</div>
            <div className="text-[10px] font-semibold tracking-widest uppercase text-zinc-500 font-mono mb-1">
              Todos
            </div>
          </>
        )}
        {list && results.length === 0 && (
          <div className="text-sm text-zinc-500 text-center mt-10">Nenhum emoji para "{filter}".</div>
        )}
        <div className="flex flex-wrap">{results.map((e) => cell(e, ""))}</div>
      </div>

      <div className="h-11 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-3 px-4 shrink-0">
        {preview && (
          <>
            <span className="text-2xl">{preview.emoji}</span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-zinc-800 dark:text-zinc-100 truncate">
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
    </div>
  );
}
