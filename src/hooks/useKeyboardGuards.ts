import { useEffect } from "react";

/** Window-wide rules for keys the browser would otherwise handle on its own. */
export function useKeyboardGuards() {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // A held Enter clicks a focused button over and over: it could confirm
      // an action, or press a button of the screen that has just opened.
      if (e.key === "Enter" && e.repeat && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, []);
}
