import { useCallback } from "react";
import { useExpiringState } from "./useExpiringState";

const CONFIRM_MS = 4000;

/**
 * Risky actions only run on a second, separate Enter. Asking about another
 * action (or waiting) forgets the first one.
 */
export function useConfirm() {
  const [pending, setPending] = useExpiringState<string>(CONFIRM_MS);

  /** True when `key` was already waiting for its second Enter. */
  const confirm = (key: string): boolean => {
    setPending(pending === key ? null : key);
    return pending === key;
  };
  const cancel = useCallback(() => setPending(null), [setPending]);

  return { pending, confirm, cancel };
}

/** Enter or Space on a focused button: the browser reports no mouse button presses. */
export const isKeyboardClick = (e: React.MouseEvent) => e.detail === 0;
