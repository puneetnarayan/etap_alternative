import { sanitizeSizing, type SizingOptions } from "@/core";
import { keep, kept } from "./keep";

/**
 * The settings of the Transformer sizing page (limits, factors, rating, feeder block), kept in the browser so that the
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
    keep(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: the SLD page uses the defaults */
  }
}

export function loadSizing(): StoredSizing | null {
  try {
    const t = kept(KEY);
    return t ? sanitizeSizing(JSON.parse(t)) : null;
  } catch {
    return null;
  }
}
