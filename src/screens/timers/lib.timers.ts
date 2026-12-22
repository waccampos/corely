/** Understands "timer 10m café" and "lembrar amanhã às 9h reunião". */

import { splitKeyword } from "@/extensions/actions";

const TIMER_WORDS = ["timer", "temporizador"];
const REMINDER_WORDS = ["lembrar", "lembrete", "lembre"];

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_DURATION = 365 * DAY;

export type TimerMode = "timer" | "reminder";

export interface NewTimer {
  label: string;
  dueAt: number;
  /** Null for a reminder at a fixed time. */
  durationMs: number | null;
}

/** The text after the keyword, or null when it isn't a timer command. */
export function splitTimerQuery(query: string): { mode: TimerMode; text: string } | null {
  const [word, text, hadSpace] = splitKeyword(query);
  if (!hadSpace) return null;
  const w = word.toLowerCase();
  if (TIMER_WORDS.includes(w)) return { mode: "timer", text };
  if (REMINDER_WORDS.includes(w)) return { mode: "reminder", text };
  return null;
}

/** A piece understood at the start of the text, and what follows it. */
interface Taken<T> {
  value: T;
  rest: string;
}

const UNIT = /^(\d{1,6})\s*(horas?|hrs?|h|minutos?|mins?|m|segundos?|segs?|s)(?![\p{L}])/iu;

/** "1h30", "1 hora e 30 minutos", "90s". */
function takeDuration(text: string): Taken<number> | null {
  let rest = text;
  let total = 0;
  let found = false;
  for (;;) {
    const m = UNIT.exec(found ? rest.replace(/^\s*(e\s+)?/i, "") : rest);
    if (!m) break;
    const from = found ? rest.replace(/^\s*(e\s+)?/i, "") : rest;
    const unit = m[2][0].toLowerCase();
    total += Number(m[1]) * (unit === "h" ? HOUR : unit === "m" ? MINUTE : SECOND);
    rest = from.slice(m[0].length);
    found = true;
    // "1h30": minutes without a unit, only glued to the hours.
    const glued = unit === "h" && /^(\d{1,2})(?=\s|$)/.exec(rest);
    if (glued) {
      total += Number(glued[1]) * MINUTE;
      rest = rest.slice(glued[0].length);
      break;
    }
  }
  // "10m2": not a duration.
  return found && /^(\s|$)/.test(rest) ? { value: total, rest } : null;
}

const WEEKDAYS = [/^dom/i, /^seg/i, /^ter/i, /^qua/i, /^qui/i, /^sex/i, /^s[áa]b/i];
const DAY_WORD =
  /^(hoje|amanh[ãa]|(?:domingo|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado)(?:-feira)?|(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?)(?=\s|$)\s*/i;
const CLOCK = /^(\d{1,2})(?::(\d{2})|h(\d{2})?)(?=\s|$)/i;
/** "às 15 horas": without "às" that would be a duration. */
const CLOCK_IN_WORDS = /^(\d{1,2})(?:\s*horas?)(?=\s|$)/i;

/** Local time, or null for a date that doesn't exist (31/02). */
function localTime(year: number, month: number, day: number, h: number, min: number): number | null {
  const d = new Date(year, month, day, h, min);
  return d.getMonth() === month && d.getDate() === day ? d.getTime() : null;
}

/** "15h", "amanhã às 9:30", "15h amanhã", "25/12 às 8h". */
function takeMoment(text: string, now: number): Taken<number> | null {
  let day = DAY_WORD.exec(text);
  let rest = day ? text.slice(day[0].length) : text;
  const at = /^([àa]s?)\s+/i.exec(rest);
  if (at) rest = rest.slice(at[0].length);
  const clock = CLOCK.exec(rest) ?? (at || day ? CLOCK_IN_WORDS.exec(rest) : null);
  if (!clock) return null;
  const h = Number(clock[1]);
  const min = Number(clock[2] ?? clock[3] ?? 0);
  if (h > 23 || min > 59) return null;
  rest = rest.slice(clock[0].length);
  if (!day) {
    day = DAY_WORD.exec(rest.trimStart());
    if (day) rest = rest.trimStart().slice(day[0].length);
  }

  const today = new Date(now);
  const inDays = (n: number) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
    return localTime(d.getFullYear(), d.getMonth(), d.getDate(), h, min);
  };
  const next = (first: number | null, later: () => number | null) =>
    first !== null && first > now ? first : later();

  let value: number | null;
  if (!day) {
    value = next(inDays(0), () => inDays(1));
  } else if (day[2]) {
    const onYear = (y: number) => localTime(y, Number(day[3]) - 1, Number(day[2]), h, min);
    value = day[4]
      ? onYear(Number(day[4]))
      : next(onYear(today.getFullYear()), () => onYear(today.getFullYear() + 1));
  } else if (/^hoje/i.test(day[1])) {
    value = inDays(0);
  } else if (/^amanh/i.test(day[1])) {
    value = inDays(1);
  } else {
    const ahead = (WEEKDAYS.findIndex((w) => w.test(day[1])) - today.getDay() + 7) % 7;
    value = next(inDays(ahead), () => inDays(ahead + 7));
  }
  return value === null ? null : { value, rest };
}

type When = Pick<NewTimer, "dueAt" | "durationMs">;

function takeWhen(mode: TimerMode, text: string, now: number): Taken<When> | null {
  const after = (d: Taken<number> | null): Taken<When> | null =>
    d && d.value > 0 && d.value <= MAX_DURATION
      ? { value: { dueAt: now + d.value, durationMs: d.value }, rest: d.rest }
      : null;
  if (mode === "timer") return after(takeDuration(text));
  const relative = /^(?:em|daqui\s+a)\s+/i.exec(text);
  if (relative) return after(takeDuration(text.slice(relative[0].length)));
  // The clock first: "lembrar 15h" is a time, not "in 15 hours".
  const moment = takeMoment(text, now);
  if (moment) return { value: { dueAt: moment.value, durationMs: null }, rest: moment.rest };
  // A time or date that doesn't exist ("25h") isn't a duration either.
  return CLOCK.test(text) || DAY_WORD.test(text) ? null : after(takeDuration(text));
}

const cleanLabel = (s: string) => s.trim().replace(/^(?:(?:de|para)\s+|[:–-]\s*)/i, "");

/** The time may come first ("10m café") or last ("reunião às 15h"). */
export function parseTimer(mode: TimerMode, text: string, now: number): NewTimer | null {
  const input = text.normalize("NFC").trim();
  // "timer 10 café": minutes, the only unit that makes sense alone.
  const bare = mode === "timer" ? /^(\d{1,4})(?=\s|$)/.exec(input) : null;
  const first =
    takeWhen(mode, input, now) ?? (bare && takeWhen(mode, `${bare[1]}m${input.slice(bare[0].length)}`, now));
  if (first) return { ...first.value, label: cleanLabel(first.rest) };
  for (const gap of input.matchAll(/\s+/g)) {
    let label = input.slice(0, gap.index);
    let when = input.slice(gap.index + gap[0].length);
    const startsWithDay = DAY_WORD.test(when);
    // "amanhã reunião às 15h": the day belongs to the time, not the label.
    const day = mode === "reminder" ? DAY_WORD.exec(label) : null;
    if (day) {
      label = label.slice(day[0].length);
      when = `${day[0].trim()} ${when}`;
    }
    const last = takeWhen(mode, when, now);
    if (last && last.rest.trim() === "") return { ...last.value, label: label.trim() };
    // An impossible date must not end up in the label, with today's time.
    if (mode === "reminder" && startsWithDay) return null;
  }
  return null;
}

/** "1 h 30 min", "45 s". */
export function formatDuration(ms: number): string {
  const total = Math.round(ms / SECOND);
  const parts = [
    [Math.floor(total / 3600), "h"],
    [Math.floor((total % 3600) / 60), "min"],
    [total % 60, "s"],
  ] as const;
  return parts
    .filter(([n]) => n > 0)
    .map(([n, u]) => `${n} ${u}`)
    .join(" ");
}

/** Countdown: "9:58", "1:02:03", "2 d 3 h". */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / SECOND));
  const h = Math.floor(total / 3600);
  if (h >= 24) return `${Math.floor(h / 24)} d ${h % 24} h`;
  const two = (n: number) => String(n).padStart(2, "0");
  const min = Math.floor((total % 3600) / 60);
  return h > 0 ? `${h}:${two(min)}:${two(total % 60)}` : `${min}:${two(total % 60)}`;
}

/** "hoje às 15:00", "amanhã às 09:00", "25/12 às 08:00". */
export function formatDue(dueAt: number, now: number): string {
  const due = new Date(dueAt);
  const base = new Date(now);
  const isDay = (n: number) =>
    due.toDateString() === new Date(base.getFullYear(), base.getMonth(), base.getDate() + n).toDateString();
  const two = (n: number) => String(n).padStart(2, "0");
  const date = `${two(due.getDate())}/${two(due.getMonth() + 1)}`;
  const year = due.getFullYear() === base.getFullYear() ? "" : `/${due.getFullYear()}`;
  const day = isDay(0) ? "hoje" : isDay(1) ? "amanhã" : date + year;
  return `${day} às ${two(due.getHours())}:${two(due.getMinutes())}`;
}
