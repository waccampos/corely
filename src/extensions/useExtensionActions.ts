import { useMemo } from "react";
import { useApp } from "@/context/AppContext";
import { useQuicklinkActions } from "@/screens/quicklinks/useQuicklinkActions";
import type { ActionGroup } from "./actions";

/**
 * Collects the action groups every enabled extension contributes for `query`.
 * Provider hooks always run (rules of hooks); disabling an extension in
 * Settings just drops its groups. Providers memoize their own output, so this
 * only recomputes when one of them actually changed.
 */
export function useExtensionActions(query: string): { top: ActionGroup[]; bottom: ActionGroup[] } {
  const { exts } = useApp();
  const quicklinks = useQuicklinkActions(query);

  return useMemo(() => {
    const providers: [string, ActionGroup[]][] = [
      ["quicklinks", quicklinks],
    ];
    const enabled = (screen: string) => exts.some((e) => e.screen === screen && e.enabled);
    const groups = providers.filter(([screen]) => enabled(screen)).flatMap(([, g]) => g);
    return {
      top: groups.filter((g) => g.position === "top" && g.items.length > 0),
      bottom: groups.filter((g) => g.position === "bottom" && g.items.length > 0),
    };
  }, [exts, quicklinks]);
}
