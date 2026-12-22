import { useEffect, useState } from "react";
import { searchFiles } from "@/lib/api";
import type { LauncherItem } from "@/types/launcher";

const SEARCH_DELAY_MS = 300;

/** Files and folders in the home directory matching `query` (2+ letters). */
export function useFileSearch(query: string, enabled: boolean): LauncherItem[] {
  const [results, setResults] = useState<LauncherItem[]>([]);

  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      searchFiles(q)
        .then(setResults)
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, enabled]);

  return results;
}
