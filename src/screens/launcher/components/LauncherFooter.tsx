import { Kbd } from "@/components/ui/kbd";
import type { LauncherItem } from "@/types/launcher";

/** What Enter does for the selected item, for the footer. */
function enterLabel(item: LauncherItem | undefined, confirming: boolean): string {
  if (!item) return "abrir";
  switch (item.type) {
    case "calculator":
      return item.kind === "error" ? "—" : "copiar";
    case "clipboard":
      return "copiar";
    case "action":
      return "executar";
    case "system":
      return confirming ? "confirmar" : item.name.toLowerCase();
    case "file":
      return item.isDir ? "abrir pasta" : "abrir arquivo";
    default:
      return "abrir";
  }
}

interface LauncherFooterProps {
  /** The selected item. */
  item: LauncherItem | undefined;
  confirming: boolean;
  hasQuery: boolean;
  /** Name of the action still running. */
  running: string | null;
  error: string | null;
  count: number;
}

export function LauncherFooter({ item, confirming, hasQuery, running, error, count }: LauncherFooterProps) {
  return (
    <div className="h-9 border-t border-zinc-200 dark:border-zinc-800 flex items-center px-4 gap-4 shrink-0">
      {(
        [
          ["↑↓", "navegar"],
          ["↵", enterLabel(item, confirming)],
          ["Esc", hasQuery ? "limpar" : "fechar"],
        ] as const
      ).map(([k, l]) => (
        <div key={k} className="flex items-center gap-1.5">
          <Kbd>{k}</Kbd>
          <span className="text-[10px] text-zinc-600">{l}</span>
        </div>
      ))}
      <div className="flex-1" />
      {running && !error && (
        <span role="status" className="text-[10px] text-zinc-500 truncate max-w-[50%] animate-pulse">
          Executando {running}…
        </span>
      )}
      {error && (
        <span role="alert" className="text-[10px] text-red-500 truncate max-w-[50%]">
          {error}
        </span>
      )}
      <span className="text-[10px] text-zinc-600 font-mono">
        {count} {count === 1 ? "resultado" : "resultados"}
      </span>
    </div>
  );
}
