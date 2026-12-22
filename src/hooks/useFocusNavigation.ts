import { useCallback, useEffect, useRef } from "react";
import { isNavKey, isTextField, nextIndex, wrapped } from "@/lib/navigation";

interface Options {
  /** The only navigation of the screen: arrows work even with nothing focused. */
  primary?: boolean;
  /** Text that ↑ and ↓ scroll from anywhere in the panel. */
  scroll?: React.RefObject<HTMLElement | null>;
  /** ← on the first item of a row, → on the last one: leave the panel. */
  onLeft?: () => void;
  onRight?: () => void;
  onEscape?: () => void;
}

const FOCUSABLE = 'button, input, textarea, a[href], [tabindex="0"]';
const LINE = 40;

const order = (el: HTMLElement) => Number(el.dataset.navOrder ?? 0);

/** Focusable elements by visual row: `data-nav-row` groups, else one each. */
function rowsOf(root: HTMLElement): HTMLElement[][] {
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
    .filter((el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0)
    .sort((a, b) => order(a) - order(b));
  const rows: HTMLElement[][] = [];
  let lastGroup: Element | null = null;
  for (const el of items) {
    const group = el.closest<HTMLElement>("[data-nav-row]");
    const row = rows[rows.length - 1];
    const cols = Number(group?.dataset.navCols ?? Infinity);
    if (row && group && group === lastGroup && row.length < cols) row.push(el);
    else rows.push([el]);
    lastGroup = group;
  }
  return rows;
}

/** Whether the cursor is on the first/last visual line (long lines wrap). */
function onEdgeLine(el: HTMLTextAreaElement, edge: "first" | "last"): boolean {
  if (el.selectionStart !== el.selectionEnd) return false;
  const before = el.value.slice(0, el.selectionStart);
  const after = el.value.slice(el.selectionStart);
  if ((edge === "first" ? before : after).includes("\n")) return false;
  const mirror = document.createElement("div");
  const style = getComputedStyle(el);
  for (const p of ["font", "letterSpacing", "lineHeight", "padding", "boxSizing", "tabSize"] as const) {
    mirror.style[p] = style[p];
  }
  Object.assign(mirror.style, {
    position: "absolute",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    width: `${el.clientWidth}px`,
  });
  // A mark at each end and one at the cursor: same height, same line.
  const markAt = () => mirror.appendChild(document.createElement("span"));
  const start = markAt();
  start.textContent = "\u200b";
  mirror.append(before);
  const cursor = markAt();
  cursor.textContent = "\u200b";
  mirror.append(after);
  const end = markAt();
  end.textContent = "\u200b";
  document.body.append(mirror);
  const same = cursor.offsetTop === (edge === "first" ? start : end).offsetTop;
  mirror.remove();
  return same;
}

/** Scrolls `el`; false when it was already at that end. */
function scrollWith(el: HTMLElement, key: string): boolean {
  const before = el.scrollTop;
  const page = Math.max(el.clientHeight - LINE, LINE);
  if (key === "ArrowDown") el.scrollTop += LINE;
  if (key === "ArrowUp") el.scrollTop -= LINE;
  if (key === "PageDown") el.scrollTop += page;
  if (key === "PageUp") el.scrollTop -= page;
  if (key === "Home") el.scrollTop = 0;
  if (key === "End") el.scrollTop = el.scrollHeight;
  return el.scrollTop !== before;
}

/**
 * Arrow navigation of a form or panel, where the focus itself moves: ↑ and ↓
 * between rows, ← and → inside one. Text keeps its arrows until its first or
 * last line, and sliders keep ← and →. `panelProps` go on the container.
 */
export function useFocusNavigation(options: Options = {}) {
  const root = useRef<HTMLElement | null>(null);
  const last = useRef<{ el: HTMLElement; index: number } | null>(null);

  const handleKey = (e: KeyboardEvent, from: Element | null) => {
    const el = root.current;
    if (!el || e.defaultPrevented || e.isComposing) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (e.key === "Escape") {
      if (!options.onEscape) return;
      e.preventDefault();
      options.onEscape();
      return;
    }
    if (e.key === "Enter" && from instanceof HTMLInputElement && from.type === "color") {
      // Browsers only open the chooser with Space.
      e.preventDefault();
      if (!e.repeat) from.click();
      return;
    }
    if (!isNavKey(e.key)) return;

    const rows = rowsOf(el);
    const row = rows.findIndex((r) => r.includes(from as HTMLElement));
    if (row < 0) {
      // Nothing here has the focus: go back to the last place.
      e.preventDefault();
      restore();
      return;
    }
    const horizontal = e.key === "ArrowLeft" || e.key === "ArrowRight";
    const col = rows[row].indexOf(from as HTMLElement);
    const text = isTextField(from) ? from : null;

    if (horizontal) {
      if (from instanceof HTMLInputElement && from.type === "range") return;
      const right = e.key === "ArrowRight";
      if (text) {
        const edge = right ? text.value.length : 0;
        const leaves = right ? options.onRight : options.onLeft;
        if (!leaves || text.selectionStart !== edge || text.selectionEnd !== edge) return;
      }
      e.preventDefault();
      const next = rows[row][col + (right ? 1 : -1)];
      if (next && !text) next.focus();
      else if (right) options.onRight?.();
      else options.onLeft?.();
      return;
    }

    if (text && (e.key === "Home" || e.key === "End")) return;
    if (from instanceof HTMLTextAreaElement) {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      if (!onEdgeLine(from, e.key === "ArrowUp" ? "first" : "last")) return;
    }
    e.preventDefault();
    const scroll = options.scroll?.current;
    if (scroll) {
      scrollWith(scroll, e.key);
      return;
    }
    // Long texts scroll until their end, and only then let go.
    if ((from as HTMLElement).hasAttribute("data-nav-scroll")) {
      if (scrollWith(from as HTMLElement, e.key) || e.repeat || !e.key.startsWith("Arrow")) return;
    }
    const next = nextIndex(e.key, row, rows.length);
    if (e.repeat && wrapped(e.key, row, next)) return;
    // Straight down inside a grid; otherwise, the start of the row.
    const group = (r: number) => rows[r][0].closest("[data-nav-row]");
    const sameGrid = group(row) !== null && group(next) === group(row);
    rows[next][sameGrid ? Math.min(col, rows[next].length - 1) : 0].focus();
  };

  /** Focuses the last place used, or its neighbour when it is gone. */
  const restore = useCallback(() => {
    if (!root.current) return;
    const items = rowsOf(root.current).flat();
    const el = last.current?.el;
    if (el && items.includes(el)) el.focus();
    else items[Math.min(last.current?.index ?? 0, items.length - 1)]?.focus();
  }, []);

  const focusFirst = useCallback(() => {
    if (root.current) rowsOf(root.current)[0]?.[0]?.focus();
  }, []);

  const latest = useRef(handleKey);
  latest.current = handleKey;
  const { primary = false } = options;

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    // A focused item that disappears or gets disabled takes the focus away.
    const observer = new MutationObserver(() => {
      const lost = last.current?.el;
      if (!lost || (lost.isConnected && !(lost as HTMLButtonElement).disabled)) return;
      const active = document.activeElement;
      if (active === lost || active === document.body || active === null) restore();
    });
    observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    const onKey = (e: KeyboardEvent) => {
      if (e.target === document.body || e.target === document) latest.current(e, null);
    };
    if (primary) document.addEventListener("keydown", onKey);
    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKey);
    };
  }, [primary, restore]);

  const setRoot = useCallback((el: HTMLElement | null) => {
    root.current = el;
  }, []);

  const panelProps = {
    ref: setRoot,
    "data-nav-panel": true,
    onKeyDown: (e: React.KeyboardEvent) => handleKey(e.nativeEvent, e.target as Element),
    onFocus: (e: React.FocusEvent) => {
      const items = root.current ? rowsOf(root.current).flat() : [];
      const index = items.indexOf(e.target as HTMLElement);
      if (index >= 0) last.current = { el: items[index], index };
    },
    // Left on purpose (Tab, the mouse, the list beside): nothing to give back.
    onBlur: (e: React.FocusEvent) => {
      if (e.relatedTarget && !root.current?.contains(e.relatedTarget)) last.current = null;
    },
  };

  return { panelProps, focusFirst };
}
