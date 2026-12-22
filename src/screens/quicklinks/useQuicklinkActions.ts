import { hideWindow } from "@/lib/api";
import { useMemo } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { ActionEntry } from "@/types/launcher";
import { useStoredList } from "@/hooks/useStoredList";
import type { ActionGroup } from "@/extensions/actions";
import { splitKeyword } from "@/extensions/actions";
import type { Quicklink } from "./lib.quicklinks";
import {
  DEFAULT_QUICKLINKS,
  QUICKLINKS_KEY,
  buildUrl,
  fallbackLink,
  hasPlaceholder,
  isValidUrl,
  matchQuicklinks,
  sanitizeQuicklink,
} from "./lib.quicklinks";

/** Opens only http(s) URLs, even if stored data was tampered with. */
export async function openAndHide(url: string) {
  if (!isValidUrl(url)) {
    console.warn("[quicklinks] refusing to open non-http(s) URL:", url);
    return;
  }
  await openUrl(url);
  await hideWindow();
}

export function useQuicklinks() {
  return useStoredList<Quicklink>(QUICKLINKS_KEY, DEFAULT_QUICKLINKS, sanitizeQuicklink);
}

export function useQuicklinkActions(query: string): ActionGroup[] {
  const [links] = useQuicklinks();

  return useMemo(() => {
    const raw = query.trim();
    if (!raw) return [];

    const [keyword, term, hadSpace] = splitKeyword(raw);
    const matches = matchQuicklinks(links, keyword, term, hadSpace);

    const items: ActionEntry[] = matches.map(({ link, term, url }) => ({
      type: "action",
      id: `quicklink:${link.id}`,
      icon: "🔗",
      name: term ? `Buscar "${term}" no ${link.name}` : `Abrir ${link.name}`,
      subtitle: term || !hasPlaceholder(link.url) ? url : `Digite "${link.keyword} termo" para buscar`,
      run: () => openAndHide(url),
    }));

    // "g gatos" is an explicit command and goes first. A bare "tr" or "gi" is
    // only a suggestion: it must not take Enter away from apps like
    // Transmission or GIMP, so it goes below the regular results.
    const groups: ActionGroup[] = [{ title: "Quicklinks", position: hadSpace ? "top" : "bottom", items }];

    // Always offer a web search at the end, unless a quicklink already took the query.
    const fallback = fallbackLink(links);
    if (fallback && !(hadSpace && matches.length > 0)) {
      const url = buildUrl(fallback, raw);
      groups.push({
        title: "Buscar na web",
        position: "bottom",
        items: [
          {
            type: "action",
            id: `quicklink-fallback:${fallback.id}`,
            icon: "🌐",
            name: `Buscar "${raw}" no ${fallback.name}`,
            subtitle: url,
            run: () => openAndHide(url),
          },
        ],
      });
    }
    return groups;
  }, [query, links]);
}
