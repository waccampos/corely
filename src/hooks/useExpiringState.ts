import { useEffect, useState } from "react";

/**
 * State that goes back to null `ms` after being set: "Desfazer" offers,
 * second-click confirmations, transient errors.
 */
export function useExpiringState<T>(ms: number) {
  const [value, setValue] = useState<T | null>(null);

  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => setValue(null), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);

  return [value, setValue] as const;
}
