import { useMemo } from "react";
import { useApp } from "@/context/AppContext";
import { useQuicklinkActions } from "@/screens/quicklinks/useQuicklinkActions";
import { useSnippetActions } from "@/screens/snippets/useSnippetActions";
import { useProcessActions } from "@/screens/processes/useProcessActions";
import type { ActionGroup } from "./actions";

/**
 * Collects the action groups every enabled extension contributes for `query`.
 * Provider hooks always run (rules of hooks); disabling an extension in
 * Settings just drops its groups. Providers memoize their own output, so this
 * only recomputes when one of them actually changed.
 */
export interface ExtensionActions {
  top: ActionGroup[];
  auto: ActionGroup[];
  bottom: ActionGroup[];
}

export function useExtensionActions(query: string): ExtensionActions {
  const { exts } = useApp();
  const enabled = (screen: string) => exts.some((e) => e.screen === screen && e.enabled);
  const quicklinks = useQuicklinkActions(query);
  const snippets = useSnippetActions(query);
  // Scanning /proc is expensive: don't even search when the extension is off.
  const processes = useProcessActions(query, enabled("processes"));

  return useMemo(() => {
    const providers: [string, ActionGroup[]][] = [
      ["processes", processes],
      ["snippets", snippets],
      ["quicklinks", quicklinks],
    ];
    const groups = providers.filter(([screen]) => enabled(screen)).flatMap(([, g]) => g);
    const at = (pos: ActionGroup["position"]) => groups.filter((g) => g.position === pos && g.items.length > 0);
    return { top: at("top"), auto: at("auto"), bottom: at("bottom") };
  }, [exts, quicklinks, snippets, processes]);
}
