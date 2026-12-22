import { useEffect, useState } from "react";
import { getAnswer } from "@/lib/api";
import type { AnswerEntry } from "@/types/launcher";
import { ANSWER_GROUP } from "./groups";

/** Answer card for `query` (math, currency, dates…), or null. */
export function useAnswer(query: string): AnswerEntry | null {
  const [entry, setEntry] = useState<AnswerEntry | null>(null);

  useEffect(() => {
    const raw = query.trim();
    if (!raw) {
      setEntry(null);
      return;
    }
    let stale = false;
    getAnswer(raw)
      .then((r) => {
        if (stale) return;
        // Only a well-formed result becomes a card (never an empty/odd payload).
        const ok = r && typeof r.value === "string" && r.value !== "" && r.kind in ANSWER_GROUP;
        setEntry(ok ? { type: "answer", id: "answer", name: r.value, ...r } : null);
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
