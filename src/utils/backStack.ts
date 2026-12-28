/**
 * Android Back button: one hardware listener (in App.tsx) asks the screens first,
 * newest first. A screen handler returns true when it used the press (for example
 * it closed an open report); otherwise App goes back to the previous module.
 * React runs a child's effects before its parent's, so screens cannot rely on
 * BackHandler's own listener order; this list keeps the order right.
 */
type BackFn = () => boolean;
const handlers: BackFn[] = [];

export function registerBackHandler(fn: BackFn): () => void {
  handlers.push(fn);
  return () => {
    const i = handlers.lastIndexOf(fn);
    if (i >= 0) handlers.splice(i, 1);
  };
}

export function runScreenBackHandlers(): boolean {
  for (let i = handlers.length - 1; i >= 0; i -= 1) {
    try {
      if (handlers[i]()) return true;
    } catch {
      // a broken handler must never block Back
    }
  }
  return false;
}
