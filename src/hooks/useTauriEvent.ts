import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";

/** Subscribes to a backend event. `handler` must be stable (useCallback). */
export function useTauriEvent<T>(event: string, handler: (payload: T) => void) {
  useEffect(() => {
    const unlisten = listen<T>(event, (e) => handler(e.payload)).catch(() => () => {});
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [event, handler]);
}
