import { gridColumns, gridRows, headerRow, LOAD_FIELDS, type GridRow, type ListKind } from "./load-grid";
import { parseLoadSheet } from "./transformer-sizing";
import type { Sheet } from "./load-edit";

/**
 * An edited Excel file brought back into the list: what is different. The new sheet takes the place of the old one; this only says
 * which of its rows are new, which cells have another value, and which rows are gone. Moved rows are not a change.
 */
export interface ListChanges {
  /** The sheet to use from now on (choices written as the list stores them). */
  sheet: Sheet;
  /** By row number of the new sheet and column id: the value before ("" = blank). */
  cells: Map<number, Record<string, string>>;
  added: Set<number>;
  removed: string[];
  addedColumns: string[];
  removedColumns: string[];
}

const low = (v: string) => v.trim().toLowerCase();

/** The file as a list, or why it cannot be used. */
export function compareLists(before: Sheet, file: Sheet, kind: ListKind): { changes?: ListChanges; problem?: string } {
  const errors = parseLoadSheet(file as never).errors;
  if (errors.length) return { problem: errors.join(" ") };

  const old = stored(before, kind), sheet = stored(file, kind);
  const a = columns(old, kind), b = columns(sheet, kind);
  const both = [...b.keys()].filter((k) => a.has(k));
  const full = (x: GridRow) => Object.values(x.cells).some((v) => v !== "");
  const was = gridRows(old, kind).filter(full), now = gridRows(sheet, kind).filter(full);
  const val = (r: GridRow, id: string | undefined) => (id === undefined ? "" : r.cells[id] ?? "");
  const get = (r: GridRow, side: Map<string, string>, k: string) => val(r, side.get(k));

  // Which old row is which new row: the same tag, else all values the same, else the same description, each in the order of the list.
  const mate = new Map<GridRow, GridRow>(), used = new Set<GridRow>();
  const join = (n: GridRow, o: GridRow) => { mate.set(n, o); used.add(o); };
  const pass = (keyOf: (r: GridRow, side: Map<string, string>) => string, single = false) => {
    const free = new Map<string, GridRow[]>(), count = new Map<string, number>();
    for (const o of was) if (!used.has(o)) { const k = keyOf(o, a); if (k) free.set(k, [...(free.get(k) ?? []), o]); }
    for (const n of now) if (!mate.has(n)) { const k = keyOf(n, b); count.set(k, (count.get(k) ?? 0) + 1); }
    for (const n of now) {
      if (mate.has(n)) continue;
      const k = keyOf(n, b), q = free.get(k);
      if (!k || !q?.length || (single && (q.length > 1 || count.get(k)! > 1))) continue;
      join(n, q.shift()!);
    }
  };
  pass((r, s) => low(get(r, s, "tag")), true);
  pass((r, s) => both.map((k) => low(get(r, s, k))).join("\u0001"));
  pass((r, s) => low(get(r, s, "description")));
  // A row whose name was changed too: it stands between the same neighbours as before.
  const place = new Map(was.map((o, i) => [o, i]));
  let prev = -1;
  for (const n of now) {
    const o = mate.get(n);
    if (o) { prev = place.get(o)!; continue; }
    const next = was[prev + 1];
    if (next && !used.has(next)) { join(n, next); prev++; }
  }

  const cells = new Map<number, Record<string, string>>(), added = new Set<number>();
  const same = (x: string, y: string) => x === y || (x !== "" && y !== "" && Number(x) === Number(y));
  for (const n of now) {
    const o = mate.get(n);
    if (!o) { added.add(n.row); continue; }
    const c: Record<string, string> = {};
    for (const [k, id] of b) { const x = val(n, id), y = get(o, a, k); if (!same(x, y)) c[id] = y; }
    if (Object.keys(c).length) cells.set(n.row, c);
  }
  const name = (r: GridRow) => [get(r, a, "tag"), get(r, a, "description")].filter(Boolean).join(" ") || `Row ${r.row}`;
  const title = (k: string) => LOAD_FIELDS[kind].find((f) => f.id === k)?.title ?? k.slice(4);
  return { changes: {
    sheet, cells, added, removed: was.filter((o) => !used.has(o)).map(name),
    addedColumns: [...b.keys()].filter((k) => !a.has(k)).map(title), removedColumns: [...a.keys()].filter((k) => !b.has(k)).map(title),
  } };
}

/** "Motor" or "working" typed in Excel, or a small w: written like the choice of the dropdown. */
function stored(sheet: Sheet, kind: ListKind): Sheet {
  const h = headerRow(sheet), { at } = gridColumns(sheet, kind);
  const picks = LOAD_FIELDS[kind].filter((f) => f.kind === "list" && !f.free && at[f.id] !== undefined);
  return sheet.map((r, i) => {
    if (i <= h) return r;
    let out = r;
    for (const f of picks) {
      const v = r[at[f.id]!], hit = typeof v === "string" ? f.choices!.find((c) => low(c.label) === low(v) || low(c.value) === low(v)) : undefined;
      if (hit && hit.value !== v) { if (out === r) out = [...r]; (out as unknown[])[at[f.id]!] = hit.value || null; }
    }
    return out;
  });
}

/** Column key -> id in the grid. Own columns go by their title, because their position may differ in the file. */
function columns(sheet: Sheet, kind: ListKind): Map<string, string> {
  const { at, own } = gridColumns(sheet, kind);
  return new Map([...LOAD_FIELDS[kind].filter((f) => at[f.id] !== undefined).map((f) => [f.id, f.id] as const), ...own.map((c) => [`own:${c.title}`, c.id] as const)]);
}
