import type { SizingOptions } from "@/core";

/**
 * The settings of the Transformer sizing page (limits, factors, rating, feeder block), kept for this browser tab so that the
 * SLD page draws the same combination. Reads and writes never throw: private windows may block storage.
 */
const KEY = "opd:sizing-options:v1";

export interface StoredSizing {
  opts: SizingOptions;
  /** Secondary voltages (V) selected on the sizing page. */
  voltages: number[];
}

export function saveSizing(s: StoredSizing): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: the SLD page uses the defaults */
  }
}

export function loadSizing(): StoredSizing | null {
  try {
    const t = sessionStorage.getItem(KEY);
    return t ? (JSON.parse(t) as StoredSizing) : null;
  } catch {
    return null;
  }
}
