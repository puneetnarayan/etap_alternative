import { sizeTransformers, type RawLoadRow, type SizingOptions, type SizingResult } from "@/core";

/**
 * `sizeTransformers` with the last few results kept. The shell and the page of a tool size the same list with the same settings, so
 * the work is done once. The key is the whole input, so a changed value is never served an old result.
 */
const last = new Map<string, SizingResult>();
const KEEP = 4;

export function sizeCached(rows: RawLoadRow[], voltageV: number, opts: SizingOptions): SizingResult {
  const key = JSON.stringify([voltageV, opts, rows]);
  const hit = last.get(key);
  if (hit) return hit;
  const result = sizeTransformers(rows, voltageV, opts);
  last.set(key, result);
  if (last.size > KEEP) last.delete(last.keys().next().value!);
  return result;
}
