import { useCallback, useMemo } from "react";
import { useApp } from "@/context/AppContext";
import { useQuicklinkActions } from "@/screens/quicklinks/useQuicklinkActions";
import { useSnippetActions } from "@/screens/snippets/useSnippetActions";
import { useProcessActions } from "@/screens/processes/useProcessActions";
import { useEmojiActions } from "@/screens/emoji/useEmojiActions";
import { useScriptActions } from "@/screens/scripts/useScriptActions";
import { useWindowActions } from "@/screens/windows/useWindowActions";
import { useTimerActions } from "@/screens/timers/useTimerActions";
import { useQrActions } from "@/screens/qrcode/useQrActions";
import { useDockerActions } from "@/screens/docker/useDockerActions";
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
  const enabled = useCallback((screen: string) => exts.some((e) => e.screen === screen && e.enabled), [exts]);
  const quicklinks = useQuicklinkActions(query);
  const snippets = useSnippetActions(query);
  // Scanning /proc is expensive: don't even search when the extension is off.
  const processes = useProcessActions(query, enabled("processes"));
  const emoji = useEmojiActions(query, enabled("emoji"));
  const scripts = useScriptActions(query, enabled("scripts"));
  const windows = useWindowActions(query, enabled("windows"));
  const timers = useTimerActions(query, enabled("timers"));
  const qrcode = useQrActions(query, enabled("qrcode"));
  const docker = useDockerActions(query, enabled("docker"));

  return useMemo(() => {
    const providers: [string, ActionGroup[]][] = [
      // Order matters among groups of the same position: snippets come
      // before emoji so an exact ":sig" snippet beats the ":" emoji shorthand.
      ["processes", processes],
      ["snippets", snippets],
      ["emoji", emoji],
      ["scripts", scripts],
      ["windows", windows],
      ["timers", timers],
      ["qrcode", qrcode],
      ["docker", docker],
      ["quicklinks", quicklinks],
    ];
    const groups = providers.filter(([screen]) => enabled(screen)).flatMap(([, g]) => g);
    const at = (pos: ActionGroup["position"]) =>
      groups.filter((g) => g.position === pos && g.items.length > 0);
    return { top: at("top"), auto: at("auto"), bottom: at("bottom") };
  }, [enabled, quicklinks, snippets, processes, emoji, scripts, windows, timers, qrcode, docker]);
}
