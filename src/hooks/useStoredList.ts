import { useCallback, useState } from "react";

/**
 * Turns one stored element into a valid item, or null to drop it. Stored data
 * can be edited by hand or come from an older version, so never trust it.
 */
export type Sanitizer<T> = (raw: unknown) => T | null;

/** Reads a JSON array from localStorage, falling back to `defaults`. */
export function loadStoredList<T>(key: string, defaults: T[], sanitize: Sanitizer<T>): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const seen = new Set<unknown>();
        const items = parsed
          .map(sanitize)
          .filter((x): x is T => x !== null)
          .filter((x) => {
            // Duplicate ids (hand-edited data) would collide as React keys.
            const id = (x as { id?: unknown }).id;
            if (id === undefined) return true;
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          });
        // An explicitly emptied list stays empty; a list of garbage doesn't.
        if (items.length > 0 || parsed.length === 0) return items;
      }
    }
  } catch {
    /* corrupted value: fall back to defaults */
  }
  return defaults;
}

/** Narrowing helper for sanitizers: all listed keys are strings. */
export function hasStringFields<K extends string>(raw: unknown, keys: K[]): raw is Record<K, string> {
  return (
    typeof raw === "object" &&
    raw !== null &&
    keys.every((k) => typeof (raw as Record<string, unknown>)[k] === "string")
  );
}

/** A list persisted in localStorage under `key`. */
export function useStoredList<T>(key: string, defaults: T[], sanitize: Sanitizer<T>) {
  const [items, setItemsState] = useState<T[]>(() => loadStoredList(key, defaults, sanitize));

  const setItems = useCallback(
    (next: T[] | ((prev: T[]) => T[])) => {
      setItemsState((prev) => {
        const value = typeof next === "function" ? (next as (p: T[]) => T[])(prev) : next;
        localStorage.setItem(key, JSON.stringify(value));
        return value;
      });
    },
    [key],
  );

  return [items, setItems] as const;
}
