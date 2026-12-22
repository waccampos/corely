import { useCallback, useEffect, useId, useRef, useState } from "react";
import { isNavKey, isTextField, isTypingKey, nextIndex, wrapped } from "@/lib/navigation";

interface Options<T> {
  items: T[];
  getId: (item: T) => string;
  /** Enter on the marked item; `action` is the marked button, if any. */
  onEnter: (item: T, action: string | null, e: KeyboardEvent) => void;
  /** Buttons of a row, reached with → and ←. */
  actions?: (item: T) => string[];
  /** → goes straight to the second action: Enter already does the first. */
  skipFirstAction?: boolean;
  /** Text of the filter: changing it marks the first item again. */
  query?: string;
  setQuery?: (query: string) => void;
  /** Item marked at first, instead of the first one. */
  initialId?: string | null;
  cols?: number;
  sections?: number[];
  /** → on a list without row actions: enters the panel at its right. */
  onRight?: (item: T) => void;
  /** Delete, when there is no text for it to erase. */
  onDelete?: (item: T) => void;
  /** Esc, before anything else here. True when it did something. */
  onEscape?: () => boolean;
  /** The mouse marks the row it moves over. Off where marking opens a panel. */
  hover?: boolean;
  /** Off while something else covers the list. */
  enabled?: boolean;
}

// Scrolling sends mouse events to the row that lands under a resting pointer:
// only a real movement may change the selection.
let pointer: { x: number; y: number } | null = null;
let pointerMoved = false;
function trackPointer(e: MouseEvent) {
  pointerMoved = pointer !== null && (pointer.x !== e.screenX || pointer.y !== e.screenY);
  pointer = { x: e.screenX, y: e.screenY };
}

/**
 * Arrow navigation of a list or grid. The keyboard focus stays in one place
 * (the "home": the filter, or the list itself) and a single item is marked:
 * the highlighted item, the visible one and the one Enter acts on are always
 * the same. The mark follows the item's id, not its position.
 */
export function useListNavigation<T>(options: Options<T>) {
  const { items, getId, query, initialId = null, hover = true, enabled = true } = options;
  const uid = useId();
  const home = useRef<HTMLElement | null>(null);
  /** `id` is null until the user moves: the mark stays on the first item. */
  const [mark, setMark] = useState<{ id: string | null; action: string | null }>({
    id: initialId,
    action: null,
  });
  /** Where the marked item was: its neighbour takes over when it is gone. */
  const lastIndex = useRef(0);
  /** With text in the filter, ← and → belong to it until ↑ or ↓ is used. */
  const arrowsInList = useRef(false);

  const [lastQuery, setLastQuery] = useState(query);
  if (lastQuery !== query) {
    setLastQuery(query);
    setMark({ id: null, action: null });
  }

  const found =
    mark.id === null ? Math.min(0, items.length - 1) : items.findIndex((i) => getId(i) === mark.id);
  const index = found >= 0 ? found : Math.min(lastIndex.current, items.length - 1);
  const selected = index >= 0 ? items[index] : null;
  const selectedId = selected && getId(selected);
  const lost = found < 0 && selectedId !== null;
  const available = (selected && options.actions?.(selected)) ?? [];
  const action = !lost && mark.action && available.includes(mark.action) ? mark.action : null;

  useEffect(() => {
    if (lost) setMark({ id: selectedId, action: null });
    else if (index >= 0) lastIndex.current = index;
  }, [lost, index, selectedId]);

  const domId = (i: number) => `${uid}-${i}`;
  const activeId = index >= 0 ? domId(index) : undefined;

  useEffect(() => {
    const row = activeId ? document.getElementById(activeId) : null;
    if (!row) return;
    const show = () => row.scrollIntoView?.({ block: "nearest" });
    show();
    // A notice above the list shrinks it, which could hide the marked row.
    if (!row.parentElement || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(show);
    observer.observe(row.parentElement);
    return () => observer.disconnect();
  }, [activeId, selectedId]);

  const focusHome = useCallback(() => home.current?.focus(), []);
  // The panel of the last item went away with it, and with the focus.
  useEffect(() => {
    if (selectedId === null && document.activeElement === document.body) focusHome();
  }, [selectedId, focusHome]);

  const select = useCallback((id: string | null, a: string | null = null) => setMark({ id, action: a }), []);

  const handleKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const target = e.target instanceof Element ? e.target : null;
    const filter = isTextField(home.current) ? home.current : null;
    const atHome = target === home.current;
    if (!atHome && isTextField(target)) return;

    const onButton = !!target?.closest("button, a[href]");
    if (filter && isTypingKey(e) && !(onButton && e.key === " ")) {
      arrowsInList.current = false;
      // Focused now, the field still receives this key.
      if (!atHome) filter.focus();
      return;
    }
    // Panels next to the list have their own navigation.
    if (target?.closest("[data-nav-panel]")) return;

    if (e.key === "Escape") {
      if (options.onEscape?.()) setMark({ id: selectedId, action: null });
      else if (action) setMark({ id: selectedId, action: null });
      else if (query?.trim()) options.setQuery?.("");
      else return;
      e.preventDefault();
      focusHome();
      return;
    }
    if (e.altKey || e.metaKey || e.shiftKey) return;

    if (e.key === "Enter") {
      // A focused button outside the list does its own job.
      if (!atHome && onButton) return;
      e.preventDefault();
      // Only a separate press may run (or confirm) something.
      if (e.repeat || !selected) return;
      setMark({ id: selectedId, action });
      options.onEnter(selected, action, e);
      return;
    }
    if (e.ctrlKey) return;

    if (e.key === "Delete" && options.onDelete && selected) {
      if (filter && atHome && filter.selectionStart !== filter.value.length) return;
      e.preventDefault();
      options.onDelete(selected);
      return;
    }

    if (!isNavKey(e.key)) return;
    const vertical = !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key);
    if (!vertical && atHome && filter?.value && !arrowsInList.current) return;
    e.preventDefault();
    if (vertical) arrowsInList.current = true;
    if (!atHome) focusHome();
    if (!selected) return;

    const { cols = 1, sections } = options;
    if (cols === 1 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const at = action ? available.indexOf(action) : -1;
      if (e.key === "ArrowLeft") {
        setMark({ id: selectedId, action: at > 0 ? available[at - 1] : null });
      } else if (available.length > 0) {
        const next = at < 0 && options.skipFirstAction ? 1 : at + 1;
        setMark({ id: selectedId, action: available[Math.min(next, available.length - 1)] });
      } else {
        options.onRight?.(selected);
      }
      return;
    }

    const next = nextIndex(e.key, index, items.length, { cols, sections });
    // A held key stops at the end; a new press goes around.
    if (e.repeat && wrapped(e.key, index, next)) return;
    setMark({ id: getId(items[next]), action: null });
  };

  // Heard on the whole screen: arrows work wherever the focus is.
  const latest = useRef(handleKey);
  latest.current = handleKey;
  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => latest.current(e);
    document.addEventListener("keydown", handler);
    document.addEventListener("mousemove", trackPointer, true);
    home.current?.focus();
    return () => {
      document.removeEventListener("keydown", handler);
      document.removeEventListener("mousemove", trackPointer, true);
    };
  }, [enabled]);

  const setHome = useCallback((el: HTMLElement | null) => {
    home.current = el;
  }, []);

  return {
    selected,
    selectedId,
    /** Marked button of the marked row. */
    action,
    select,
    focusHome,
    /** For the element that keeps the focus: the filter, or the list. */
    homeProps: { ref: setHome, "aria-activedescendant": activeId },
    rowProps: (item: T, i = items.indexOf(item)) => ({
      id: domId(i),
      "aria-current": i === index ? (true as const) : undefined,
      onMouseMove: () => {
        if (hover && pointerMoved && i !== index) select(getId(item));
      },
    }),
    /** For the buttons of a row. The focus never stays on them. */
    actionProps: (item: T, name: string) => ({
      tabIndex: -1,
      "data-marked": getId(item) === selectedId && action === name ? true : undefined,
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
      onFocus: () => select(getId(item), name),
    }),
  };
}
