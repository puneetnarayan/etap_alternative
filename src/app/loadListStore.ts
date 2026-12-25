import { forget, keep, kept } from "./keep";

/** The load list in use (uploaded, and changed on the SLD), kept in the browser. */
const KEY = "opd:last-load-list";

export interface StoredLoadList {
  fileName: string;
  /** The sheet exactly as read (first row = headers). */
  sheet: unknown[][];
  /** True once it was changed in the app: it then differs from the uploaded file. */
  edited?: boolean;
}

export const forgetLoadList = () => forget(KEY);

export function saveLoadList(fileName: string, sheet: readonly (readonly unknown[])[], edited = false): void {
  try {
    const plain = sheet.map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v)));
    keep(KEY, JSON.stringify({ fileName, sheet: plain, ...(edited ? { edited } : {}) } satisfies StoredLoadList));
  } catch {
    /* storage unavailable: the MCC tab will ask for the file instead */
  }
}

export function loadLoadList(): StoredLoadList | null {
  try {
    const t = kept(KEY);
    return t ? (JSON.parse(t) as StoredLoadList) : null;
  } catch {
    return null;
  }
}
