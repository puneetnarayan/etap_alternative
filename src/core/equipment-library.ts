import { EQUIP_FIELDS, EQUIP_KINDS, FEEDER_GIVEN, isFeederKind, isOwnField, KEY_TITLE, keyLabel, typedOf, type EquipEdit, type EquipField, type EquipKind } from "./equipment";
import { sanitizeShow, type ShowChoice } from "./equipment-show";
import type { PlantProject } from "./plant";

/**
 * The equipment library and the user's own fields (docs/equipment.md): one for all projects. It holds only what the user puts in.
 * An item that takes the values of an entry keeps a link to it (`lib` in its details). A changed entry is never put into items by itself.
 * Every change here gives the same result each time it is applied; new ids are made by the caller.
 */
export interface LibEntry { id: string; kind: EquipKind; name: string; values: Record<string, string> }
/** `off`: removed by the user. Kept, so that the typed values can come back. */
export interface OwnField { id: string; kind: EquipKind; title: string; off?: boolean }
export interface EquipLibrary { entries: LibEntry[]; fields: OwnField[]; /** Fields on the SLD and in the ECR report, by type of switchboard. */ show?: Record<string, ShowChoice> }
export const EMPTY_LIBRARY: EquipLibrary = { entries: [], fields: [] };
const KINDS = Object.keys(EQUIP_FIELDS) as EquipKind[], MAX = { entries: 5000, fields: 300 };

/** The fields of a kind with the user's own ones, which come before the datasheet number. */
export function fieldsOf(lib: EquipLibrary, kind: EquipKind): EquipField[] {
  const base = EQUIP_FIELDS[kind], n = base.findIndex((f) => f.id === "sheet");
  const own = lib.fields.filter((f) => f.kind === kind && !f.off).map((f): EquipField => ({ id: f.id, title: f.title, section: "Own fields", width: Math.min(260, Math.max(100, Math.round(f.title.length * 7.3) + 36)) }));
  return [...base.slice(0, n), ...own, ...base.slice(n)];
}
/** Fields of an entry: all but what belongs to a single item. */
export const entryFields = (lib: EquipLibrary, kind: EquipKind) => fieldsOf(lib, kind).filter((f) => f.id !== "tag" && f.id !== "layout");
/** What an item takes from an entry. Check notes and remarks stay with the entry. */
export const givenFields = (lib: EquipLibrary, kind: EquipKind) => entryFields(lib, kind).filter((f) => f.id !== "checked" && f.id !== "remarks");
export const mainData = (lib: EquipLibrary, e: LibEntry) => givenFields(lib, e.kind).filter((f) => f.id !== "sheet" && e.values[f.id]).slice(0, 5).map((f) => `${f.title}: ${e.values[f.id]}`).join(" · ");

export interface LibEdit { id: string; kind: EquipKind; /** "name" or a field. */ field: string; value: string; /** The entry may be new; without it a removed entry stays removed. */ fresh?: boolean }
export function setEntries(lib: EquipLibrary, edits: readonly LibEdit[]): EquipLibrary {
  const entries = [...lib.entries], checked = new Set(edits.filter((e) => e.field === "checked").map((e) => e.id));
  for (const x of edits) {
    let n = entries.findIndex((e) => e.id === x.id);
    if (n < 0) { if (!x.fresh || !x.value.trim() || entries.length >= MAX.entries) continue; n = entries.push({ id: x.id, kind: x.kind, name: "", values: {} }) - 1; }
    const e = entries[n], v = x.value.trim().slice(0, x.field === "name" ? 80 : 200);
    if (x.field === "name") { if (e.name !== v) entries[n] = { ...e, name: v }; continue; }
    if (!known(x.field, e.kind) || (e.values[x.field] ?? "") === v) continue;
    const values = { ...e.values };
    if (v) values[x.field] = v; else delete values[x.field];
    if (x.field !== "checked" && x.field !== "remarks" && !checked.has(x.id)) delete values.checked; // it was checked with the old value
    entries[n] = { ...e, values };
  }
  return entries.length === lib.entries.length && entries.every((e, i) => e === lib.entries[i]) ? lib : { ...lib, entries };
}
const known = (id: string, kind: EquipKind) => isOwnField(id) || (id !== "tag" && id !== "layout" && EQUIP_FIELDS[kind].some((f) => f.id === id));
export const removeEntries = (lib: EquipLibrary, ids: readonly string[]): EquipLibrary => ({ ...lib, entries: lib.entries.filter((e) => !ids.includes(e.id)) });

/** Entries as they were, for undo: only the ones that a change touched. */
export type LibSnap = { id: string; at: number; entry?: LibEntry }[];
export function snapEntries(a: EquipLibrary, b: EquipLibrary): LibSnap {
  const out: LibSnap = [];
  a.entries.forEach((e, at) => { if (b.entries.find((x) => x.id === e.id) !== e) out.push({ id: e.id, at, entry: e }); });
  for (const e of b.entries) if (!a.entries.some((x) => x.id === e.id)) out.push({ id: e.id, at: 0 });
  return out;
}
export function restoreEntries(lib: EquipLibrary, snap: LibSnap): EquipLibrary {
  const entries = [...lib.entries];
  for (const s of snap) { const n = entries.findIndex((e) => e.id === s.id); if (!s.entry) { if (n >= 0) entries.splice(n, 1); } else if (n >= 0) entries[n] = s.entry; else entries.splice(Math.min(s.at, entries.length), 0, s.entry); }
  return { ...lib, entries };
}

/* ---- own fields ---- */
const low = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
/** Why a title cannot be used, or undefined. Excel files find the columns by their title. */
export function fieldProblem(lib: EquipLibrary, kind: EquipKind, title: string, except?: string): string | undefined {
  if (title.trim().length > 60) return "At most 60 characters.";
  const taken = [KEY_TITLE, "Tag", "Name", "PMCC", "Bus", "Calculated kVA", "Feeds", "Panel", "Type", "From the design", "Service", "W × D × H (mm), layout app", "W × D × H (mm)", "Data", "Library", "Used in", "Status", ...(isFeederKind(kind) ? FEEDER_GIVEN[kind].map((g) => g.title) : []), ...fieldsOf(lib, kind).filter((f) => f.id !== except).map((f) => f.title)];
  if (taken.some((t) => low(t) === low(title))) return "There is already a column with this name.";
  return lib.fields.length >= MAX.fields ? "The library has the most fields it can hold." : undefined;
}
/** A field that was removed before comes back with its values. */
export function addField(lib: EquipLibrary, f: OwnField): EquipLibrary {
  if (lib.fields.some((x) => x.kind === f.kind && !x.off && low(x.title) === low(f.title))) return lib;
  const old = lib.fields.find((x) => x.kind === f.kind && low(x.title) === low(f.title));
  return { ...lib, fields: old ? lib.fields.map((x) => (x === old ? { id: x.id, kind: x.kind, title: f.title.trim() } : x)) : [...lib.fields, { id: f.id, kind: f.kind, title: f.title.trim() }] };
}
export const changeField = (lib: EquipLibrary, id: string, to: { title?: string; off?: boolean }): EquipLibrary => ({ ...lib, fields: lib.fields.map((f) => (f.id === id ? { ...f, ...to } : f)) });

/* ---- entries and items ---- */
/** The changes that put an entry into an item, and how many typed values they would replace. */
export function takeEntry(lib: EquipLibrary, entry: LibEntry, item: { key: string; typed: Record<string, string> }, replace: boolean): { edits: EquipEdit[]; conflicts: number } {
  const edits: EquipEdit[] = [{ key: item.key, id: "lib", value: entry.id }]; let conflicts = 0;
  for (const f of givenFields(lib, entry.kind)) {
    const v = entry.values[f.id], now = item.typed[f.id]?.trim() ?? "";
    if (!v || v === now) continue;
    if (now) conflicts++;
    if (!now || replace) edits.push({ key: item.key, id: f.id, value: v });
  }
  return { edits, conflicts };
}
/** The values of an item that a new entry can start with. */
export const entryFrom = (lib: EquipLibrary, kind: EquipKind, typed: Record<string, string>) => Object.fromEntries(givenFields(lib, kind).flatMap((f) => (typed[f.id]?.trim() ? [[f.id, typed[f.id].trim()]] : [])));

export interface LibUse { project: string; ecr: string; key: string; /** "BHQ, ECR1: TR-01" */ label: string; typed: Record<string, string> }
/** Items that took their values from an entry, in all projects, by entry. */
export function usesOf(projects: readonly PlantProject[]): Map<string, LibUse[]> {
  const out = new Map<string, LibUse[]>();
  for (const p of projects) for (const e of p.ecrs) for (const [key, v] of Object.entries(e.equip ?? {})) if (v.lib) out.set(v.lib, [...(out.get(v.lib) ?? []), { project: p.id, ecr: e.id, key, label: `${p.name}, ${e.name}: ${keyLabel(e, key)}`, typed: typedOf(e, key) }]);
  for (const l of out.values()) l.sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
  return out;
}
export interface LibGap { use: LibUse; field: string; title: string; now: string; next: string }
/** Values of linked items that are not the ones of the entry. A blank value of the entry asks for nothing. */
export const gapsOf = (lib: EquipLibrary, entry: LibEntry, uses: readonly LibUse[]): LibGap[] =>
  uses.flatMap((use) => givenFields(lib, entry.kind).flatMap((f) => { const next = entry.values[f.id], now = use.typed[f.id]?.trim() ?? ""; return next && next !== now ? [{ use, field: f.id, title: f.title, now, next }] : []; }));
/** The entry that an item was filled from, and whether the item still has its values. */
export function linkOf(lib: EquipLibrary, kind: EquipKind, typed: Record<string, string>): { entry: LibEntry; changed: boolean } | undefined {
  const entry = typed.lib ? lib.entries.find((e) => e.id === typed.lib && e.kind === kind) : undefined;
  return entry && { entry, changed: givenFields(lib, kind).some((f) => entry.values[f.id] && entry.values[f.id] !== (typed[f.id]?.trim() ?? "")) };
}

/* ---- storage and files ---- */
export function sanitizeLibrary(raw: unknown): EquipLibrary {
  const o = raw && typeof raw === "object" ? (raw as { entries?: unknown; fields?: unknown; show?: unknown }) : {}, list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []) as Record<string, unknown>[];
  const id = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,60}$/.test(v), kind = (v: unknown): v is EquipKind => KINDS.includes(v as EquipKind), seen = new Set<string>(), once = (x: string) => !seen.has(x) && !!seen.add(x);
  const fields = list(o.fields).slice(0, MAX.fields).flatMap((f): OwnField[] => (typeof f.id === "string" && isOwnField(f.id) && kind(f.kind) && typeof f.title === "string" && f.title.trim() && once(f.id) ? [{ id: f.id, kind: f.kind, title: f.title.trim().slice(0, 60), ...(f.off === true ? { off: true } : {}) }] : []));
  const entries = list(o.entries).slice(0, MAX.entries).flatMap((e): LibEntry[] => {
    if (!id(e.id) || !kind(e.kind) || !once(e.id)) return [];
    const k = e.kind, values = Object.fromEntries(Object.entries((e.values ?? {}) as object).filter((x): x is [string, string] => known(x[0], k) && typeof x[1] === "string" && x[1].trim() !== "").map(([a, b]) => [a, b.trim().slice(0, 200)]));
    return [{ id: e.id, kind: k, name: typeof e.name === "string" ? e.name.trim().slice(0, 80) : "", values }];
  });
  const show = sanitizeShow(o.show);
  return { entries, fields, ...(show ? { show } : {}) };
}
/** Adds what is missing; nothing that is there is changed. */
export function mergeLibrary(lib: EquipLibrary, more: EquipLibrary): EquipLibrary {
  const entries = more.entries.filter((e) => !lib.entries.some((x) => x.id === e.id)), fields: OwnField[] = [];
  for (const f of more.fields.filter((x) => !lib.fields.some((y) => y.id === x.id))) {
    let title = f.title; const all = { ...lib, fields: [...lib.fields, ...fields] };
    for (let n = 2; !f.off && n < 99 && fieldProblem(all, f.kind, title); n++) title = `${f.title.slice(0, 54)} (${n})`; // Excel finds columns by their title
    fields.push({ ...f, title });
  }
  const show = Object.entries(more.show ?? {}).filter(([k]) => !lib.show?.[k]);
  return entries.length || fields.length || show.length ? sanitizeLibrary({ entries: [...lib.entries, ...entries], fields: [...lib.fields, ...fields], show: { ...lib.show, ...Object.fromEntries(show) } }) : lib;
}
/** An edited library file: rows with the key of an entry change it, others change the entry of the same name or are new. */
export function readLibraryFile(sheets: readonly { sheet: string; data: readonly (readonly unknown[])[] }[], lib: EquipLibrary, newId: () => string): { edits: LibEdit[]; changed: number; added: number; cleared: number } | { error: string } {
  const edits: LibEdit[] = [], changed = new Set<string>(), added = new Set<string>(); let cleared = 0, found = false;
  for (const { kind, sheet } of EQUIP_KINDS) {
    const rows = sheets.find((s) => s.sheet === sheet)?.data ?? [], h = rows.findIndex((r) => r.includes("Name") && r.includes(KEY_TITLE));
    if (h < 0) continue;
    found = true;
    const col = (t: string) => rows[h].findIndex((c) => low(String(c ?? "")) === low(t)), at = [{ id: "name", at: col("Name") }, ...entryFields(lib, kind).map((f) => ({ id: f.id, at: col(f.title) }))].filter((c) => c.at >= 0), k = col(KEY_TITLE);
    for (const r of rows.slice(h + 1)) {
      const cell = (n: number) => { const x = r[n]; return (x instanceof Date ? x.toISOString().slice(0, 10) : String(x ?? "")).trim(); };
      if (!at.some((c) => cell(c.at))) continue;
      const name = low(cell(at[0].at)), old = lib.entries.find((e) => e.kind === kind && e.id === cell(k)) ?? (name ? lib.entries.find((e) => e.kind === kind && low(e.name) === name) : undefined), id = old?.id ?? newId();
      for (const c of at) {
        const v = cell(c.at).slice(0, c.id === "name" ? 80 : 200), was = c.id === "name" ? old?.name ?? "" : old?.values[c.id] ?? "";
        if (v === was) continue;
        if (!v) cleared++;
        edits.push({ id, kind, field: c.id, value: v, ...(old ? {} : { fresh: true }) }); (old ? changed : added).add(id);
      }
    }
  }
  return found ? { edits, changed: changed.size, added: added.size, cleared } : { error: "This is not a library file of this app: no sheet has the columns “Name” and “" + KEY_TITLE + "”. Use “Excel” to get a file, fill it in and bring it back." };
}
