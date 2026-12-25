import { normalizeMethod, normalizeStatus } from "./imcc";
import { parseStarter } from "./protection";
import { loadColumns, parseLoadSheet, type LoadColumn } from "./transformer-sizing";
import { EMPTY_LOAD, loadProblem, type LoadValues, type Sheet } from "./load-edit";

/**
 * The load list as an editable sheet (page "Load list"). Unlike the feeder panel of the SLD, unfinished rows are allowed here: they are
 * marked, and the calculation leaves them out as it does for an uploaded list. Rows are numbered as in the sheet (1-based).
 */
export type ListKind = "pmcc" | "imcc";
export interface Choice { value: string; label: string }
/** `free`: the choices are suggestions, other values may be typed. */
export interface LoadField { id: LoadColumn; title: string; kind: "text" | "number" | "list"; choices?: Choice[]; free?: boolean; width: number }
/** Kind of a column added by the user, by its header text. */
export type ColumnDefs = Record<string, { kind: "text" | "number" | "list"; choices?: string[] }>;
export interface CellEdit { row: number; id: string; value: string }

const same = (...v: string[]): Choice[] => v.map((x) => ({ value: x, label: x }));
/** Suggested motor ratings (kW). Any other value can be typed. */
export const KW_CHOICES = [0.75, 1.1, 1.5, 2.2, 3.7, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250, 315, 355];

const fields = (types: Choice[], duty: Choice[], volts: string[]): LoadField[] => [
  { id: "tag", title: "Tag", kind: "text", width: 82 },
  { id: "description", title: "Description", kind: "text", width: 178 },
  { id: "type", title: "Type", kind: "list", choices: types, width: 114 },
  { id: "starter", title: "Starter", kind: "list", choices: [{ value: "", label: "By the rules" }, ...same("DOL", "Star-delta", "Soft starter")], width: 98 },
  { id: "kw", title: "kW", kind: "number", choices: same(...KW_CHOICES.map(String)), free: true, width: 64 },
  { id: "amps", title: "Amps", kind: "number", width: 66 },
  { id: "voltage", title: "Volts", kind: "number", choices: same(...volts), free: true, width: 68 },
  { id: "status", title: "Duty", kind: "list", choices: duty, width: 88 },
  { id: "group", title: "Duty group", kind: "list", choices: [], free: true, width: 104 },
];
export const LOAD_FIELDS: Record<ListKind, LoadField[]> = {
  pmcc: fields([{ value: "DOL", label: "Motor" }, { value: "VFD", label: "Motor on VFD" }, { value: "Feeder", label: "Feeder" }], [{ value: "W", label: "Working" }, { value: "S", label: "Standby" }], ["433", "690"]),
  // The IMCC design does not read a starter column: its Type column says RDOL or soft starter.
  imcc: fields([{ value: "DOL", label: "DOL" }, { value: "RDOL", label: "RDOL" }, { value: "VFD", label: "VFD" }, { value: "SS", label: "Soft starter" }, { value: "Feeder", label: "Feeder" }],
    [{ value: "W", label: "Working" }, { value: "S", label: "Standby" }, { value: "Spare", label: "Spare" }], ["433"]).filter((f) => f.id !== "starter" && f.id !== "tag"),
};

const HEADERS: Record<LoadColumn, string> = {
  tag: "Tag", description: "Description", type: "Type", starter: "Starter method", kw: "kW rating (kW)", amps: "Amps rating (A)", voltage: "Voltage level (V)", status: "W/S", group: "Duty/standby group",
};
export const newLoadSheet = (kind: ListKind): Sheet => [LOAD_FIELDS[kind].map((f) => HEADERS[f.id])];

const str = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
const blankRow = (r: readonly unknown[]) => r.every((c) => str(c) === "");
export const headerRow = (sheet: Sheet) => sheet.findIndex((r) => !blankRow(r));

/** Where the columns are: the known ones by field, the user's own by position ("c:3"). */
export function gridColumns(sheet: Sheet, kind: ListKind): { at: Record<string, number | undefined>; own: { id: string; index: number; title: string }[] } {
  const h = headerRow(sheet), header = h < 0 ? [] : sheet[h];
  const at: Record<string, number | undefined> = { ...loadColumns(header) };
  const shown = new Set(LOAD_FIELDS[kind].map((f) => at[f.id]));
  const width = Math.max(0, ...sheet.map((r) => r.length));
  const own = Array.from({ length: width }, (_, index) => ({ id: `c:${index}`, index, title: str(header[index]) }))
    .filter((c) => !shown.has(c.index) && (c.title !== "" || sheet.some((r) => str(r[c.index]) !== "")));
  for (const c of own) at[c.id] = c.index;
  return { at, own };
}

export interface GridRow { row: number; cells: Record<string, string> }
/** The rows under the header, blank ones between them included, blank ones at the end left out. Values are as stored. */
export function gridRows(sheet: Sheet, kind: ListKind): GridRow[] {
  const h = headerRow(sheet), { at } = gridColumns(sheet, kind);
  let last = sheet.length;
  while (last > h + 1 && blankRow(sheet[last - 1])) last--;
  return sheet.slice(h + 1, last).map((r, i) => ({ row: h + 2 + i, cells: Object.fromEntries(Object.entries(at).map(([id, c]) => [id, str(r[c!])])) }));
}

const numeric = (t: string) => { const m = t.replace(/,/g, "").match(/^-?\d+(\.\d+)?$/); return m ? Number(m[0]) : undefined; };

/** Text as typed or pasted, turned into what the list stores: "Motor on VFD" -> "VFD", "1,200" -> 1200. Unknown text is kept (and marked). */
function stored(field: LoadField | undefined, own: "text" | "number" | "list" | undefined, text: string): unknown {
  const t = text.trim();
  if (t === "") return null;
  if (field?.choices && !field.free) {
    const hit = field.choices.find((c) => c.label.toLowerCase() === t.toLowerCase() || c.value.toLowerCase() === t.toLowerCase());
    if (hit) return hit.value === "" ? null : hit.value;
  }
  return field?.kind === "number" || own === "number" ? numeric(t) ?? t : t;
}

/** Writes cells. A row number beyond the end adds rows. Returns the same sheet when nothing changes. */
export function setCells(sheet: Sheet, kind: ListKind, edits: readonly CellEdit[], defs: ColumnDefs = {}): Sheet {
  const h = headerRow(sheet), { at, own } = gridColumns(sheet, kind);
  const out = [...sheet];
  let changed = false;
  let width = Math.max(...sheet.map((r) => r.length));
  const copied = new Set<number>();
  const line = (i: number) => { while (out.length <= i) out.push([]); if (!copied.has(i)) { out[i] = [...out[i]]; copied.add(i); } return out[i]; };
  for (const e of edits) {
    if (e.row - 1 <= h) continue;
    const field = LOAD_FIELDS[kind].find((f) => f.id === e.id);
    const mine = own.find((c) => c.id === e.id);
    if (!field && !mine) continue;
    const v = stored(field, mine && defs[mine.title]?.kind, e.value);
    let c = at[e.id];
    if (str(out[e.row - 1]?.[c ?? -1]) === str(v)) continue;
    if (c === undefined) {
      c = at[e.id] = width++;
      const head = line(h);
      while (head.length < width) head.push(null);
      head[c] = HEADERS[field!.id];
    }
    const r = line(e.row - 1);
    while (r.length <= c) r.push(null);
    r[c] = v;
    changed = true;
  }
  return changed ? out : sheet;
}

/** Values that a new row gets by itself after its first typed cell: voltage of the row above, working duty, and the type that kW or A implies. */
export function rowDefaults(sheet: Sheet, kind: ListKind, edit: CellEdit): CellEdit[] {
  const rows = gridRows(sheet, kind), now = rows.find((r) => r.row === edit.row)?.cells ?? {};
  if (edit.value.trim() === "") return [];
  const above = rows.filter((r) => r.row < edit.row && r.cells.voltage).at(-1);
  const out: CellEdit[] = [];
  const put = (id: LoadColumn, value: string) => { if (id !== edit.id && !now[id]) out.push({ row: edit.row, id, value }); };
  if (Object.values(now).every((v) => v === "")) { put("voltage", above?.cells.voltage || "433"); put("status", "W"); }
  if (edit.id === "kw" && !now.amps) put("type", "DOL");
  if (edit.id === "amps" && !now.kw) put("type", "Feeder");
  return out;
}

export function insertRow(sheet: Sheet, after: number): Sheet { const out = [...sheet]; while (out.length < after) out.push([]); out.splice(after, 0, []); return out; }
export const removeRows = (sheet: Sheet, rows: ReadonlySet<number>): Sheet => { const h = headerRow(sheet); return sheet.filter((_, i) => i <= h || !rows.has(i + 1)); };

/** Copies rows below the last of them. Tags are left out, because a tag must not be used twice. */
export function copyRows(sheet: Sheet, kind: ListKind, rows: readonly number[]): Sheet {
  const sorted = [...rows].sort((a, b) => a - b), tag = gridColumns(sheet, kind).at.tag;
  const copies = sorted.filter((r) => sheet[r - 1]).map((r) => sheet[r - 1].map((v, i) => (i === tag ? null : v)));
  const out = [...sheet];
  out.splice(sorted.at(-1) ?? sheet.length, 0, ...copies);
  return out;
}

/** Why a name cannot be used for an own column, or undefined. */
export function columnProblem(sheet: Sheet, name: string, except?: number): string | undefined {
  const n = name.trim();
  if (!n) return "Enter a name.";
  const read = Object.keys(loadColumns([n]))[0] as LoadColumn | undefined;
  if (read) return `A column with this name is read as "${HEADERS[read]}". Choose another name.`;
  const header = sheet[headerRow(sheet)] ?? [];
  if (header.some((h, i) => i !== except && str(h).toLowerCase() === n.toLowerCase())) return "There is already a column with this name.";
  return undefined;
}
export function addColumn(sheet: Sheet, name: string): Sheet {
  const h = headerRow(sheet), width = Math.max(...sheet.map((r) => r.length));
  return sheet.map((r, i) => (i === h ? [...r, ...Array(width - r.length).fill(null), name.trim()] : r));
}
export const renameColumn = (sheet: Sheet, index: number, name: string): Sheet => { const h = headerRow(sheet); return sheet.map((r, i) => (i === h ? r.map((v, j) => (j === index ? name.trim() : v)) : r)); };
export const removeColumn = (sheet: Sheet, index: number): Sheet => sheet.map((r) => r.filter((_, i) => i !== index));

/** Cells to check, by row and column, with the reason. */
export function cellFlags(sheet: Sheet, kind: ListKind): Map<number, Record<string, string>> {
  const out = new Map<number, Record<string, string>>();
  const rows = parseLoadSheet(sheet).rows;
  const flag = (row: number, id: LoadColumn, text: string) => { const f = out.get(row) ?? {}; f[id] ??= text; out.set(row, f); };
  const tags = new Map<string, number>();
  if (kind === "pmcc") for (const r of rows) if (r.tag) tags.set(r.tag.toLowerCase(), (tags.get(r.tag.toLowerCase()) ?? 0) + 1);
  for (const r of rows) {
    const n = r.rowNumber, bad = (f: string) => r.badFields?.includes(f);
    if (!r.description) flag(n, "description", "No description.");
    if (bad("kW")) flag(n, "kw", "Not a number.");
    if (bad("Amps")) flag(n, "amps", "Not a number.");
    if (bad("Voltage")) flag(n, "voltage", "Not a number.");
    if (r.kw !== undefined && !(r.kw > 0)) flag(n, "kw", "Must be above 0.");
    if (r.amps !== undefined && !(r.amps > 0)) flag(n, "amps", "Must be above 0.");
    if (r.voltageV === undefined) flag(n, "voltage", "No voltage.");
    if (r.kw === undefined && r.amps === undefined) { const feeder = /feeder/i.test(r.type); flag(n, feeder ? "amps" : "kw", feeder ? "Enter the current." : "Enter the kW or the current."); }
    if (kind === "pmcc") {
      if (r.tag && tags.get(r.tag.toLowerCase())! > 1) flag(n, "tag", "This tag is used more than once.");
      if (!/dol|vfd|feeder|^ss$|soft/i.test(r.type)) flag(n, "type", r.type ? `"${r.type}" is not a known type.` : "No type.");
      if (/feeder/i.test(r.type) && r.kw !== undefined) flag(n, "kw", "A feeder is given in amperes. With a kW value it is calculated as a DOL motor.");
      if (r.statusText) flag(n, "status", `"${r.statusText}" is not Working or Standby.`);
      if (r.starter && !parseStarter(r.starter)) flag(n, "starter", `"${r.starter}" is not a known starter.`);
    } else {
      if (!normalizeMethod(r.type)) flag(n, "type", r.type ? `"${r.type}" is not a known type.` : "No type.");
      if (!r.status && !normalizeStatus(r.statusText)) flag(n, "status", "Choose Working, Standby or Spare. Without it the load is not counted.");
    }
  }
  return out;
}

const FIELD_OF: [keyof LoadValues, LoadColumn][] = [["tag", "tag"], ["description", "description"], ["type", "type"], ["starter", "starter"], ["kw", "kw"], ["amps", "amps"], ["voltageV", "voltage"], ["status", "status"], ["group", "group"]];

/** Adds complete loads under the last row. */
export function appendLoads(sheet: Sheet, kind: ListKind, loads: readonly LoadValues[]): Sheet {
  const first = (gridRows(sheet, kind).at(-1)?.row ?? headerRow(sheet) + 1) + 1;
  return setCells(sheet, kind, loads.flatMap((l, i) => FIELD_OF.map(([k, id]) => ({ row: first + i, id, value: str(l[k]) }))));
}

/**
 * One line of quick entry: "CEP-01, Condensate pump, 90, DOL, W". The order is free except for the texts (tag, then description).
 * A number is kW; "250 A" is a current and "690 V" a voltage. A feeder's plain number is its current.
 */
export function parseQuick(line: string, defaults: { voltageV: number }): { values?: LoadValues; problem?: string } {
  const parts = line.split(/[,\t;]/).map((x) => x.trim()).filter(Boolean);
  if (parts.length === 0) return {};
  const v: LoadValues = { ...EMPTY_LOAD, type: "", voltageV: defaults.voltageV };
  const texts: string[] = [];
  let plain: number | undefined;
  for (const x of parts) {
    const m = x.match(/^(\d+(?:\.\d+)?)\s*(kw|a|amps?|v|kv)?$/i), u = m?.[2]?.toLowerCase();
    if (m && !u) { if (plain !== undefined) return { problem: "Two plain numbers: write 90 kW, 250 A or 690 V." }; plain = Number(m[1]); }
    else if (m && u === "kw") v.kw = Number(m[1]);
    else if (m && u!.startsWith("a")) v.amps = Number(m[1]);
    else if (m) v.voltageV = Number(m[1]) * (u === "kv" ? 1000 : 1);
    else if (/^(w|working)$/i.test(x)) v.status = "W";
    else if (/^(s|standby)$/i.test(x)) v.status = "S";
    else if (/^feeder$/i.test(x)) v.type = "Feeder";
    else if (/^(vfd|motor on vfd)$/i.test(x)) v.type = "VFD";
    else if (/^(motor|dol)$/i.test(x)) v.type = "DOL";
    else if (/^(star.?delta|soft.?starter|ss)$/i.test(x)) { v.type = "DOL"; v.starter = parseStarter(x)!; }
    else texts.push(x);
  }
  if (texts.length > 2) return { problem: `Not understood: "${texts[2]}".` };
  if (texts.length === 2) [v.tag, v.description] = texts; else v.description = texts[0] ?? "";
  if (v.type === "") v.type = v.amps !== undefined && v.kw === undefined && plain === undefined ? "Feeder" : "DOL";
  if (plain !== undefined) { if (v.type === "Feeder") v.amps ??= plain; else v.kw ??= plain; }
  const problem = loadProblem(v);
  return problem ? { problem } : { values: v };
}

export interface Several { description: string; prefix: string; start: number; working: number; standby: number; base: LoadValues }
/** Equal loads with running numbers: 2 working and 1 standby pump become CWP-01 to CWP-03 in the duty group CWP. */
export function severalLoads(s: Several): LoadValues[] {
  const n = s.working + s.standby, prefix = s.prefix.trim(), digits = Math.max(2, String(s.start + n - 1).length);
  return Array.from({ length: n }, (_, i) => ({
    ...s.base, description: `${s.description.trim()}${n > 1 ? ` ${i + 1}` : ""}`, tag: prefix ? `${prefix}-${String(s.start + i).padStart(digits, "0")}` : "",
    status: i < s.working ? "W" as const : "S" as const, group: s.standby > 0 && s.working > 0 ? s.base.group || prefix || s.description.trim() : s.base.group,
  }));
}

/** "CWP-01" -> "CWP-02" for filling down; text without a number at the end stays the same. */
export function nextInSeries(text: string, step: number): string {
  const m = text.match(/^(.*?)(\d+)$/);
  return m ? `${m[1]}${String(Number(m[2]) + step).padStart(m[2].length, "0")}` : text;
}
