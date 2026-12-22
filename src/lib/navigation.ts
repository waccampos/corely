import { cn } from "./utils";

const NAV_KEYS = [
  "ArrowDown",
  "ArrowUp",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageDown",
  "PageUp",
] as const;
const PAGE_ROWS = 8;

export const isNavKey = (key: string) => (NAV_KEYS as readonly string[]).includes(key);

interface Grid {
  cols?: number;
  /** Sizes of consecutive groups, each laid out as its own grid. */
  sections?: number[];
}

/**
 * Item that `key` moves to from item `i` of `total`. With `cols` the items
 * form a grid; without it, a list where ← and → don't change the item.
 */
export function nextIndex(key: string, i: number, total: number, { cols = 1, sections }: Grid = {}): number {
  if (total === 0) return -1;
  const last = total - 1;
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return last;
    case "ArrowRight":
      return cols === 1 ? i : (i + 1) % total;
    case "ArrowLeft":
      return cols === 1 ? i : (i - 1 + total) % total;
  }

  // Up and down walk visual rows: a section may end in an incomplete one.
  const rows: { start: number; size: number }[] = [];
  let start = 0;
  for (const length of sections ?? [total]) {
    for (let done = 0; done < length; done += cols) {
      rows.push({ start: start + done, size: Math.min(cols, length - done) });
    }
    start += length;
  }
  const row = rows.findIndex((r) => i < r.start + r.size);
  const column = i - rows[row].start;
  const inRow = (r: number) => rows[r].start + Math.min(column, rows[r].size - 1);
  switch (key) {
    case "ArrowDown":
      return inRow((row + 1) % rows.length);
    case "ArrowUp":
      return inRow((row - 1 + rows.length) % rows.length);
    case "PageDown":
      return row + PAGE_ROWS >= rows.length ? last : inRow(row + PAGE_ROWS);
    case "PageUp":
      return row < PAGE_ROWS ? 0 : inRow(row - PAGE_ROWS);
    default:
      return i;
  }
}

/** Whether going from `from` to `to` with `key` jumped over an end. */
export function wrapped(key: string, from: number, to: number): boolean {
  if (key === "ArrowDown" || key === "ArrowRight") return to < from;
  if (key === "ArrowUp" || key === "ArrowLeft") return to > from;
  return false;
}

const TEXT_INPUTS = ["text", "search", "url", "email", "tel", "password", "number"];

/** Fields where keys write text or move its cursor. */
export function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  return (
    el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUTS.includes(el.type))
  );
}

/** Elements inside `root` that can receive the focus from the keyboard. */
export const focusable = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>('button, input, textarea, a[href], [tabindex="0"]')].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0,
  );

/** Keys that change the text of a field. */
export const isTypingKey = (e: KeyboardEvent) =>
  !e.ctrlKey && !e.altKey && !e.metaKey && (e.key.length === 1 || e.key === "Backspace");

/** Look of a list row; the marked one is the one Enter acts on. */
export const rowClass = (selected: boolean) =>
  cn(
    "border-l-2",
    selected
      ? "bg-[var(--accent-dim)] border-l-[var(--accent-color)]"
      : "border-l-transparent hover:bg-zinc-200/40 dark:hover:bg-zinc-800/40",
  );
