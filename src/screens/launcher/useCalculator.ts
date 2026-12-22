import { useEffect, useState } from "react";
import { calculate } from "@/lib/api";
import type { CalculatorEntry } from "@/types/launcher";
import { CALC_GROUP } from "./groups";

/** Answer card for `query` (math, currency, dates…), or null. */
export function useCalculator(query: string): CalculatorEntry | null {
  const [entry, setEntry] = useState<CalculatorEntry | null>(null);

  useEffect(() => {
    const raw = query.trim();
    if (!raw) {
      setEntry(null);
      return;
    }
    let stale = false;
    calculate(raw)
      .then((r) => {
        if (stale) return;
        // Only a well-formed result becomes a card (never an empty/odd payload).
        const ok = r && typeof r.value === "string" && r.value !== "" && r.kind in CALC_GROUP;
        setEntry(ok ? { type: "calculator", id: "calculator", name: r.value, ...r } : null);
      })
      .catch(() => {
        if (!stale) setEntry(null);
      });
    return () => {
      stale = true;
    };
  }, [query]);

  return entry;
}
