import { loadColumns, parseLoadSheet, type LoadColumn, type RawLoadRow } from "./transformer-sizing";

/**
 * Changes to the load list made from the SLD. The load list is the one source of the design: every function returns a new sheet and the
 * sizing, SLD, MCC, BOM and schedules are worked out again from it. Only the cells that change are written; the rest stays as uploaded.
 */
export type Sheet = unknown[][];

export interface LoadValues {
  tag: string; description: string; type: string; starter: string; kw?: number; amps?: number; voltageV?: number; status: "" | "W" | "S"; group: string;
}
export const EMPTY_LOAD: LoadValues = { tag: "", description: "", type: "DOL", starter: "", status: "W", group: "" };

const COLUMN: Record<keyof LoadValues, LoadColumn> = { tag: "tag", description: "description", type: "type", starter: "starter", kw: "kw", amps: "amps", voltageV: "voltage", status: "status", group: "group" };
/** Header text of an optional column that the uploaded list does not have yet. */
const HEADER: Partial<Record<LoadColumn, string>> = { tag: "Tag", starter: "Starter method", status: "W/S", group: "Duty/standby group" };
const empty = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

export const valuesOf = (r: RawLoadRow): LoadValues => ({
  tag: r.tag ?? "", description: r.description, type: r.type, starter: r.starter ?? "", kw: r.kw, amps: r.amps, voltageV: r.voltageV, status: r.status ?? "", group: r.group ?? "",
});

/** The row of the list with this row number, or undefined (removed, or not part of the uploaded list). */
export const loadRow = (sheet: Sheet, rowNumber: number): RawLoadRow | undefined => parseLoadSheet(sheet).rows.find((r) => r.rowNumber === rowNumber);

const isFeeder = (type: string) => /feeder/i.test(type);

/** Why these values cannot be used, or undefined when they can. */
export function loadProblem(v: LoadValues): string | undefined {
  const bad = (n?: number) => n !== undefined && !(Number.isFinite(n) && n > 0);
  if (v.description.trim() === "") return "Enter a description.";
  if (bad(v.kw)) return "kW must be a number above 0.";
  if (bad(v.amps)) return "Current must be a number above 0.";
  if (v.voltageV === undefined || bad(v.voltageV)) return "Enter the voltage in volts.";
  if (isFeeder(v.type)) {
    if (v.amps === undefined) return "A feeder needs its current (A).";
    if (v.kw !== undefined) return "A feeder is given by its current (A) only: clear the kW.";
  }
  if (v.kw === undefined && v.amps === undefined) return "Enter the kW or the current (A).";
  return undefined;
}

function write(sheet: Sheet, index: number, patch: Partial<LoadValues>): Sheet {
  const out = sheet.map((r) => [...r]);
  const h = out.findIndex((r) => r.some((c) => !empty(c)));
  const cols = loadColumns(out[h]);
  let width = Math.max(...out.map((r) => r.length));
  for (const k of Object.keys(patch) as (keyof LoadValues)[]) {
    const c = COLUMN[k], v = patch[k];
    if (cols[c] === undefined) {
      if (empty(v)) continue;
      cols[c] = width++;
      while (out[h].length < width) out[h].push(null);
      out[h][cols[c]!] = HEADER[c];
    }
    while (out[index].length <= cols[c]!) out[index].push(null);
    out[index][cols[c]!] = empty(v) ? null : typeof v === "string" ? v.trim() : v;
  }
  return out;
}

export type EditResult = { sheet: Sheet; error?: undefined } | { sheet?: undefined; error: string };

/** Change values of one row. Refused with a reason when the row could not be calculated afterwards. */
export function editLoad(sheet: Sheet, rowNumber: number, patch: Partial<LoadValues>): EditResult {
  const row = loadRow(sheet, rowNumber);
  if (!row) return { error: "This load is no longer in the list." };
  const now = valuesOf(row);
  const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== now[k as keyof LoadValues])) as Partial<LoadValues>;
  if (Object.keys(changed).length === 0) return { sheet };
  // A row that was already incomplete in the uploaded list can still be improved one value at a time.
  const problem = loadProblem({ ...now, ...changed });
  return problem && problem !== loadProblem(now) ? { error: problem } : { sheet: write(sheet, rowNumber - 1, changed) };
}

/** Add a load at the end of the list. */
export function addLoad(sheet: Sheet, values: LoadValues): EditResult & { rowNumber?: number } {
  const problem = loadProblem(values);
  if (problem) return { error: problem };
  const next = [...sheet, []];
  return { sheet: write(next, next.length - 1, values), rowNumber: next.length };
}

export const removeLoad = (sheet: Sheet, rowNumber: number): Sheet => sheet.filter((_, i) => i !== rowNumber - 1);

/** Other rows that use the same tag. */
export const sameTag = (sheet: Sheet, rowNumber: number, tag: string): number =>
  tag.trim() === "" ? 0 : parseLoadSheet(sheet).rows.filter((r) => r.rowNumber !== rowNumber && (r.tag ?? "").toLowerCase() === tag.trim().toLowerCase()).length;
