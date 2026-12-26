import { EQUIP_KINDS, isFeederKind, isLvPanel, isOwnField, EQUIP_FIELDS, typedOf, type EquipField, type EquipKind } from "./equipment";
import { fieldsOf, type EquipLibrary } from "./equipment-library";
import { tagId, type FeederRow } from "./feeder-rows";
import type { Ecr, EcrSummary, PlantProject } from "./plant";

/**
 * Which equipment data is shown on the SLD and in the ECR report, chosen per type of switchboard (docs/equipment.md). One choice for all projects, kept
 * with the library. Display only: nothing is calculated from it. Types: "pmcc", "imcc", "trafo", and "o:<type>" for a panel type of the layout app.
 */
export type ShowPlace = "sld" | "xls";
/** Fields as "<kind>.<field>", for example "breaker.make". */
export interface ShowChoice { title: string; sld: string[]; xls: string[] }
export interface ShowType { key: string; title: string; /** The app draws an SLD of it. */ sld: boolean }
const kindsOf = (type: string): EquipKind[] => (type === "pmcc" || type === "imcc" ? ["panel", "breaker", "motor", "drive", "ct"] : type === "trafo" ? ["trafo"] : ["other"]);
/** On the SLD and in the report anyway. */
const FIXED = ["tag", "ratio", "vector", "impedance", "make", "remarks"];
/** Incomer and bus coupler cubicles are part of their switchboard: "6.6 kV Incomer" belongs to "6.6 kV Switchboard" (user's rule). */
const boardOf = (type: string) => { const t = type.replace(/\s+/g, " ").trim(), m = /^(.+?) (incomer|bus[ -]?coupler)$/i.exec(t); return m ? { board: `${m[1]} Switchboard`, part: m[2] } : { board: t, part: "" }; };
export const showTypeKey = (type: string) => `o:${boardOf(type).board.toLowerCase()}`;

export function showTypes(projects: readonly PlantProject[], lib: EquipLibrary): ShowType[] {
  const more = new Map<string, string>();
  for (const p of projects) for (const e of p.ecrs) for (const l of e.shared?.items ?? []) if (l.kind === "panels" && !isLvPanel(l) && l.type.trim()) { const k = showTypeKey(l.type); if (!more.has(k) || !boardOf(l.type).part) more.set(k, boardOf(l.type).board); }
  for (const [k, v] of Object.entries(lib.show ?? {})) if (k.startsWith("o:") && !more.has(k) && v.sld.length + v.xls.length) more.set(k, v.title);
  return [{ key: "pmcc", title: "PMCC", sld: true }, { key: "imcc", title: "IMCC", sld: true }, ...[...more].map(([key, title]) => ({ key, title, sld: false })).sort((a, b) => a.title.localeCompare(b.title, "en", { numeric: true })), { key: "trafo", title: "Transformers", sld: false }];
}
export interface ShowGroup { kind: EquipKind; title: string; fields: { id: string; field: EquipField }[] }
export const showGroups = (lib: EquipLibrary, type: string): ShowGroup[] => kindsOf(type).map((kind) => ({
  kind, title: kind === "panel" || kind === "other" ? "Panel" : EQUIP_KINDS.find((k) => k.kind === kind)!.sheet,
  fields: fieldsOf(lib, kind).filter((f) => f.id !== "tag" && f.id !== "layout" && !(type === "trafo" && FIXED.includes(f.id))).map((field) => ({ id: `${kind}.${field.id}`, field })),
}));
/** The chosen fields that exist now, in the order of the tables. */
export const shownFields = (lib: EquipLibrary, type: string, place: ShowPlace) => {
  const on = new Set(lib.show?.[type]?.[place]);
  return on.size ? showGroups(lib, type).flatMap((g) => g.fields.filter((f) => on.has(f.id)).map((f) => ({ ...f, kind: g.kind }))) : [];
};
export function setShow(lib: EquipLibrary, type: Pick<ShowType, "key" | "title">, place: ShowPlace, ids: readonly string[], on: boolean): EquipLibrary {
  const old = lib.show?.[type.key] ?? { title: type.title, sld: [], xls: [] }, now = new Set(old[place]);
  for (const id of ids) if (on) now.add(id); else now.delete(id);
  return now.size === old[place].length && old[place].every((x) => now.has(x)) ? lib : { ...lib, show: { ...lib.show, [type.key]: { ...old, title: type.title, [place]: [...now] } } };
}
/** Gives other types the Excel choice of one type. */
export const copyShow = (lib: EquipLibrary, from: string, to: readonly Pick<ShowType, "key" | "title">[]): EquipLibrary =>
  ({ ...lib, show: { ...lib.show, ...Object.fromEntries(to.map((t) => [t.key, { title: t.title, sld: [], xls: [...(lib.show?.[from]?.xls ?? [])] }])) } });

export function sanitizeShow(raw: unknown): Record<string, ShowChoice> | undefined {
  const out: Record<string, ShowChoice> = {};
  for (const [k, v] of Object.entries(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}).slice(0, 100)) {
    if (!/^(pmcc|imcc|trafo|o:.{1,80})$/.test(k) || !v || typeof v !== "object") continue;
    const kinds = kindsOf(k), list = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).filter((id): id is string => { if (typeof id !== "string") return false; const [kind, f] = id.split("."); return kinds.includes(kind as EquipKind) && !!f && (isOwnField(f) || EQUIP_FIELDS[kind as EquipKind].some((y) => y.id === f)); }))].slice(0, 200);
    const c = v as Partial<ShowChoice>, sld = kinds.length > 1 ? list(c.sld) : [], xls = list(c.xls);
    if (sld.length || xls.length) out[k] = { title: typeof c.title === "string" ? c.title.slice(0, 80) : k, sld, xls };
  }
  return Object.keys(out).length ? out : undefined;
}

/* ---- on the SLD ---- */
/** Texts for a drawing. Feeders by "=<tag>", outgoings to IMCCs by "~<description>"; one line each for "panel" (IMCC: "panel|<number>"), "@in|..." and "@bc|...". */
export type DrawNotes = Record<string, string[]>;
const SORT = { breaker: "b", motor: "m", drive: "d", ct: "c" } as const, PRE = { breaker: "CB ", motor: "Motor ", drive: "Drive ", ct: "" } as const;
/** "Nameplate current (A)" and "12" give "Motor nameplate current: 12 A". */
function noteText(kind: EquipKind, f: EquipField, value: string): string {
  const v = value.replace(/\s+/g, " ").trim(), unit = /^(.*?)\s*\(([^()]{1,6})\)$/.exec(f.title), pre = isFeederKind(kind) ? PRE[kind] : "", name = unit?.[1] ?? f.title;
  return `${pre ? pre + (/^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name) : name}: ${v}${unit && /^[\d.,\s]+$/.test(v) ? ` ${unit[2]}` : ""}`;
}
/** Undefined when nothing is chosen: the drawing is then the same as without this. */
export function drawNotes(lib: EquipLibrary, ecr: Ecr, s: Pick<EcrSummary, "feeders" | "imccs">, type: "pmcc" | "imcc", panel: string): DrawNotes | undefined {
  const fields = shownFields(lib, type, "sld");
  if (!fields.length) return undefined;
  const out: DrawNotes = {}, texts = (key: string, kind: EquipKind) => { const t = typedOf(ecr, key); return fields.filter((f) => f.kind === kind && t[f.field.id]?.trim()).map((f) => noteText(kind, f.field, t[f.field.id])); };
  const main = (id: string, name: string, l: string[]) => { if (l.length) out[id] = [`${name}: ${l.join("; ")}`]; };
  if (type === "pmcc") main("panel", ecr.pmccs.find((p) => p.id === panel)?.tag ?? "PMCC", texts(`p|${panel}`, "panel"));
  else for (const i of s.imccs) if (i.panel === panel) main(`panel|${i.index}`, i.tag, texts(`i|${panel}|${i.index}`, "panel"));
  for (const r of s.feeders) {
    if (r.panel !== panel || !r.id) continue;
    const l = (Object.keys(SORT) as (keyof typeof SORT)[]).filter((k) => has(r, k)).flatMap((k) => texts(`${SORT[k]}|${panel}|${r.id}`, k));
    if (/^@(in|bc)/.test(r.id)) main(r.id, r.load, l); else if (l.length) out[r.id.startsWith("@out") ? `~${r.load}` : r.id] = l;
  }
  return Object.keys(out).length ? out : undefined;
}
const has = (r: FeederRow, k: keyof typeof SORT) => (k === "motor" ? r.motor : k === "drive" ? !!r.drive : k === "ct" ? r.ct !== undefined : true);
export const notesFor = (n: DrawNotes | undefined, tag: string | undefined, description: string): string[] => (n ? (tag?.trim() ? n[tagId(tag)] : n[`~${description}`]) ?? [] : []);

/* ---- in the ECR report ---- */
export interface ShowTable { sheet: string; title: string; cols: { title: string; typed: boolean; width: number }[]; rows: (string | number | undefined)[][] }
const PLAIN: Record<string, string> = { breaker: "Breaker: ", motor: "Motor: ", drive: "VFD / soft starter: " };
const column = (f: { kind: EquipKind; field: EquipField }) => ({ title: `${PLAIN[f.kind] ?? ""}${f.field.title}`, typed: true, width: Math.max(13, f.field.width / 7) });
/** More columns for the PMCC, IMCC and Transformers sheets; `key` names the item. */
export function reportColumns(lib: EquipLibrary, ecr: Ecr, type: "pmcc" | "imcc" | "trafo") {
  const fields = shownFields(lib, type, "xls").filter((f) => !isFeederKind(f.kind));
  return { cols: fields.map(column), row: (key: string) => { const t = typedOf(ecr, key); return fields.map((f) => t[f.field.id]); } };
}
/** One table for the feeders of all PMCCs, one for those of all IMCCs, and one per panel type of the layout app. */
export function reportTables(lib: EquipLibrary, ecr: Ecr, s: Pick<EcrSummary, "feeders">): ShowTable[] {
  const out: ShowTable[] = [], given = (title: string, width: number) => ({ title, width, typed: false });
  for (const [type, name, panels] of [["pmcc", "PMCC", ecr.pmccs], ["imcc", "IMCC", ecr.imccs]] as const) {
    const fields = shownFields(lib, type, "xls").filter((f) => isFeederKind(f.kind)), rows = s.feeders.filter((r) => panels.some((p) => p.id === r.panel));
    if (!fields.length || !rows.length) continue;
    out.push({ sheet: `${name} feeders`, title: `${name} feeders (blue = typed in by the user, – = does not apply)`, cols: [given("Panel / bus", 18), given("Tag", 14), given("Load", 32), given("Duty", 11), given("Load kW", 10), given("Design current (A)", 12), given("Started by", 14), given("Breaker in the design", 28), given("CT in the design", 14), ...fields.map(column)],
      rows: rows.map((r) => [r.place, r.tag, r.load, r.duty, r.kw, r.amps === undefined ? undefined : Math.round(r.amps * 10) / 10, r.starter, r.breaker, r.ct ?? "–", ...fields.map((f) => { const k = f.kind as keyof typeof SORT; return !has(r, k) || (f.field.id.startsWith("mpr") && !r.relay) ? "–" : r.id ? typedOf(ecr, `${SORT[k]}|${r.panel}|${r.id}`)[f.field.id] : undefined; })]) });
  }
  const items = (ecr.shared?.items ?? []).filter((l) => l.kind === "panels" && !isLvPanel(l) && l.tag), used = new Set(["pmcc", "imcc", "transformers", "checks", ...out.map((t) => t.sheet.toLowerCase())]);
  for (const type of [...new Set(items.map((l) => showTypeKey(l.type)))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }))) {
    const fields = shownFields(lib, type, "xls"), mine = items.filter((l) => showTypeKey(l.type) === type), board = boardOf((mine.find((l) => !boardOf(l.type).part) ?? mine[0]).type).board, parts = mine.some((l) => boardOf(l.type).part);
    if (!fields.length) continue;
    const base = board.replace(/[\\/?*[\]:]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 28) || "Panels"; let sheet = base;
    for (let n = 2; used.has(sheet.toLowerCase()); n++) sheet = `${base} ${n}`;
    used.add(sheet.toLowerCase());
    out.push({ sheet, title: `${board} (blue = typed in by the user, sizes from the layout app)`, cols: [given("Panel", 18), ...(parts ? [given("Part", 14)] : []), given("Service", 32), given("Width (mm)", 11), given("Depth (mm)", 11), given("Height (mm)", 11), ...fields.map(column)],
      rows: mine.map((l) => { const t = typedOf(ecr, `l|${l.tag}`); return [l.tag, ...(parts ? [boardOf(l.type).part || "Cubicle"] : []), l.service, l.w, l.d, l.h, ...fields.map((f) => t[f.field.id])]; }) });
  }
  return out;
}
