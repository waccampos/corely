/**
 * "Fechar ao perder foco" must not fire while Corely itself opened a native
 * dialog (the color chooser takes focus). Suspended until the window gets
 * focus back.
 */
let suspended = false;

export function suspendAutoHide() {
  if (suspended) return;
  suspended = true;
  const resume = () => {
    suspended = false;
    window.removeEventListener("focus", resume);
  };
  window.addEventListener("focus", resume);
}

export const autoHideSuspended = () => suspended;
