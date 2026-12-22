import { useEffect } from "react";

let unsaved = 0;

/** Tells the app that leaving this screen now would interrupt some work. */
export function useUnsavedWork(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    unsaved++;
    return () => {
      unsaved--;
    };
  }, [dirty]);
}

export const hasUnsavedWork = () => unsaved > 0;
