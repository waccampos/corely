import { useEffect } from "react";
import { focusable, isTextField } from "@/lib/navigation";

/**
 * Tab goes around inside the window. Past the last element the browser would
 * leave the page, which looks just like clicking outside and closed Corely.
 */
function moveFocus(e: KeyboardEvent) {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  // Recording a shortcut: Tab may be part of it.
  if (e.target instanceof Element && e.target.closest("[data-key-capture]")) return;
  const stops = focusable(document);
  if (stops.length === 0) return;
  e.preventDefault();
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const last = stops.length - 1;
  const next = e.shiftKey ? (at <= 0 ? last : at - 1) : at === last ? 0 : at + 1;
  stops[next].focus();
  if (isTextField(stops[next]) && stops[next] instanceof HTMLInputElement) stops[next].select();
}

/** Window-wide rules for keys the browser would otherwise handle on its own. */
export function useKeyboardGuards() {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // WebKitGTK gives Shift+Tab no name, only the physical key.
      if (e.key === "Tab" || e.code === "Tab") moveFocus(e);
      // A held Enter clicks a focused button over and over: it could confirm
      // an action, or press a button of the screen that has just opened.
      if (e.key === "Enter" && e.repeat && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, []);
}
