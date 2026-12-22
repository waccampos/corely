import { useCallback, useState } from "react";

type Primitive = string | number | boolean;

/** Missing or empty values fall back to the default, typed like it. */
function parse<T extends Primitive>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  // Anything but the opposite value keeps the default.
  if (typeof fallback === "boolean") return (fallback ? raw !== "false" : raw === "true") as T;
  if (typeof fallback === "number") return Number(raw) as T;
  return raw as T;
}

/** A setting stored as plain text in localStorage under `key`. */
export function usePersistedState<T extends Primitive>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => parse(localStorage.getItem(key), fallback));

  const setAndStore = useCallback(
    (next: T) => {
      localStorage.setItem(key, String(next));
      setValue(next);
    },
    [key],
  );

  return [value, setAndStore] as const;
}
