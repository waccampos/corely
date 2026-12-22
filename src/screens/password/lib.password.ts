import type { PasswordOpts, PasswordStrength } from "./types.password";
import { UPPER, LOWER, NUMS, SYMS } from "./types.password";

const CHARSETS = {
  upper: UPPER,
  lower: LOWER,
  nums: NUMS,
  syms: SYMS,
} satisfies Record<keyof PasswordOpts, string>;

/** Unbiased random index in [0, n). */
function randomIndex(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

/**
 * Password of `len` chars using exactly the selected sets, with at least
 * one character from each of them (when `len` allows).
 */
export function generate(len: number, opts: PasswordOpts): string {
  const sets = Object.entries(CHARSETS)
    .filter(([key]) => opts[key as keyof PasswordOpts])
    .map(([, chars]) => chars);
  if (sets.length === 0) sets.push(LOWER);
  const pool = sets.join("");

  const chars = sets.slice(0, len).map((set) => set[randomIndex(set.length)]);
  while (chars.length < len) chars.push(pool[randomIndex(pool.length)]);
  // Shuffle so the guaranteed characters aren't always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const RULES = [
  (pw: string) => pw.length >= 8,
  (pw: string) => pw.length >= 12,
  (pw: string) => pw.length >= 20,
  (pw: string) => /[A-Z]/.test(pw),
  (pw: string) => /[a-z]/.test(pw),
  (pw: string) => /[0-9]/.test(pw),
  (pw: string) => /[^A-Za-z0-9]/.test(pw),
];

export function getStrength(pw: string): PasswordStrength {
  if (!pw) {
    return {
      label: "",
      color: "",
      pct: 0,
    };
  }

  const score = RULES.reduce(
    (total, rule) => total + Number(rule(pw)),
    0
  );

  if (score <= 2) {
    return {
      label: "Muito fraca",
      color: "#ef4444",
      pct: 10,
    };
  }

  if (score <= 3) {
    return {
      label: "Fraca",
      color: "#ef4444",
      pct: 25,
    };
  }

  if (score <= 5) {
    return {
      label: "Média",
      color: "#f59e0b",
      pct: 60,
    };
  }

  if (score <= 6) {
    return {
      label: "Forte",
      color: "#22c55e",
      pct: 85,
    };
  }

  return {
    label: "Muito forte",
    color: "#00e676",
    pct: 100,
  };
}
