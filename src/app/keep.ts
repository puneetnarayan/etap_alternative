/**
 * Project data of the browser. Each tab works on its own copy (sessionStorage); the latest state is also kept in localStorage, so that
 * closing the tab or the browser loses nothing and a new tab starts with it. Reads and writes never throw: storage may be blocked.
 */
export function keep(key: string, text: string): void {
  try { sessionStorage.setItem(key, text); } catch { /* blocked or full */ }
  try { localStorage.setItem(key, text); } catch { /* blocked or full */ }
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
}
