/**
 * Project data of the browser. Each tab works on its own copy (sessionStorage); the latest state is also kept in localStorage, so that
 * closing the tab or the browser loses nothing and a new tab starts with it. Reads and writes never throw: storage may be blocked.
 */
let onKeep: ((key: string, text: string | null) => void) | null = null;
/** The project store hears of every change here, so that it belongs to the open project (projects/store.ts). */
export function hearKeep(f: typeof onKeep): void { onKeep = f; }

export function keep(key: string, text: string): void {
  try { sessionStorage.setItem(key, text); } catch { /* blocked or full */ }
  try { localStorage.setItem(key, text); } catch { /* blocked or full */ }
  onKeep?.(key, text);
}
export function kept(key: string): string | null {
  try {
    const own = sessionStorage.getItem(key);
    if (own !== null) return own;
    const last = localStorage.getItem(key);
    if (last !== null) sessionStorage.setItem(key, last); // from here on this tab has its own copy
    return last;
  } catch { return null; }
}
export function forget(key: string): void {
  try { sessionStorage.removeItem(key); localStorage.removeItem(key); } catch { /* blocked */ }
  onKeep?.(key, null);
}

const mine = (key: string | null) => !!key?.startsWith("opd:") && !key.startsWith("opd:tab:");
/** Before another tab is opened: makes this tab's state the latest one. */
export function publishTab(): void {
  try { for (const k of Object.keys(sessionStorage)) if (mine(k)) localStorage.setItem(k, sessionStorage.getItem(k)!); } catch { /* blocked */ }
}
/** For a tab that only shows: takes over the latest state, whatever this tab held before. */
export function takeLatest(): void {
  try { for (const k of Object.keys(sessionStorage)) if (mine(k)) sessionStorage.removeItem(k); } catch { /* blocked */ }
}
/** For a tab that only shows: calls `f` shortly after another tab saved something. Returns the way to stop. */
export function fromOtherTab(f: () => void): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const on = (e: StorageEvent) => { if (e.storageArea !== localStorage || (e.key !== null && !mine(e.key))) return; clearTimeout(t); t = setTimeout(() => { takeLatest(); f(); }, 60); };
  window.addEventListener("storage", on);
  return () => { clearTimeout(t); window.removeEventListener("storage", on); };
}
