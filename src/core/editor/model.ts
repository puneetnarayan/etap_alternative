import { z } from "zod";
import { typeDef } from "./library";

/**
 * Project model of the SLD editor (schema version 2; version 1 in `../schema.ts` is the calculation model and stays readable there).
 * Equipment is stored once with a permanent id. A placement says where it is drawn; a connection joins two terminals.
 */
export const EDITOR_SCHEMA_VERSION = 2;

const id = z.string().min(1).max(64);
const coord = z.number().finite().min(-100000).max(100000);
const propValue = z.union([z.string().max(2000), z.number().finite()]);

export const EquipmentSchema = z.object({
  id, type: z.string().min(1), tag: z.string().max(80), name: z.string().max(200).default(""),
  voltageKv: z.number().positive().max(2000).optional(),
  props: z.record(z.string(), propValue).default({}),
  createdAt: z.string(), modifiedAt: z.string(),
});
export const PlacementSchema = z.object({
  equipmentId: id, sheetId: id, x: coord, y: coord,
  rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  /** Busbar length. */
  len: z.number().min(20).max(20000).optional(),
  layerId: id, groupId: id.optional(),
});
const EndSchema = z.object({ equipmentId: id, term: z.string().min(1) });
export const ConnectionSchema = z.object({ id, a: EndSchema, b: EndSchema });
export const SheetSchema = z.object({ id, name: z.string().max(80), size: z.enum(["A3", "A2", "A1"]).default("A3") });
export const LayerSchema = z.object({ id, name: z.string().max(80), visible: z.boolean().default(true), locked: z.boolean().default(false) });
export const EditorProjectSchema = z.object({
  schemaVersion: z.literal(EDITOR_SCHEMA_VERSION),
  id, name: z.string().max(200), createdAt: z.string(), modifiedAt: z.string(),
  equipment: z.array(EquipmentSchema), placements: z.array(PlacementSchema), connections: z.array(ConnectionSchema),
  sheets: z.array(SheetSchema).min(1), layers: z.array(LayerSchema).min(1),
});

export type Equipment = z.infer<typeof EquipmentSchema>;
export type Placement = z.infer<typeof PlacementSchema>;
export type End = z.infer<typeof EndSchema>;
export type Connection = z.infer<typeof ConnectionSchema>;
export type Sheet = z.infer<typeof SheetSchema>;
export type Layer = z.infer<typeof LayerSchema>;
export type EditorProject = z.infer<typeof EditorProjectSchema>;

/** Paper sizes, landscape, in mm. 1 drawing unit = 0.25 mm. */
export const SHEET_MM = { A3: [420, 297], A2: [594, 420], A1: [841, 594] } as const;
export const UNITS_PER_MM = 4;
export const sheetUnits = (s: Pick<Sheet, "size">) => ({ w: SHEET_MM[s.size][0] * UNITS_PER_MM, h: SHEET_MM[s.size][1] * UNITS_PER_MM });

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

export function newProject(name = "Untitled project"): EditorProject {
  const now = nowIso();
  return {
    schemaVersion: EDITOR_SCHEMA_VERSION, id: newId(), name, createdAt: now, modifiedAt: now,
    equipment: [], placements: [], connections: [],
    sheets: [{ id: newId(), name: "Sheet 1", size: "A3" }],
    layers: [{ id: "power", name: "Power", visible: true, locked: false }, { id: "protection", name: "Protection and metering", visible: true, locked: false }],
  };
}

export type ParsedProject = { ok: true; project: EditorProject } | { ok: false; errors: string[] };

/** Reads a project file. Anything that does not fit together is refused with the reason; nothing is repaired silently. */
export function parseEditorProject(text: string): ParsedProject {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { return { ok: false, errors: [`This is not a project file (${(e as Error).message}).`] }; }
  const v = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (v === 1) return { ok: false, errors: ["This is a calculation project (version 1). The SLD editor opens version 2 files."] };
  if (typeof v === "number" && v > EDITOR_SCHEMA_VERSION) return { ok: false, errors: [`This file was made by a newer version of the app (file version ${v}).`] };
  const r = EditorProjectSchema.safeParse(raw);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "file"}: ${i.message}`) };
  const errors = integrityErrors(r.data);
  return errors.length ? { ok: false, errors: errors.slice(0, 8) } : { ok: true, project: r.data };
}

/** References that do not resolve, repeated ids, unknown types. An empty list for every project the editor makes. */
export function integrityErrors(p: EditorProject): string[] {
  const out: string[] = [];
  const once = (kind: string, ids: string[]) => { const seen = new Set<string>(); for (const i of ids) { if (seen.has(i)) out.push(`${kind} id "${i}" is used twice.`); seen.add(i); } return seen; };
  const eq = once("Equipment", p.equipment.map((e) => e.id));
  const sheets = once("Sheet", p.sheets.map((s) => s.id));
  const layers = once("Layer", p.layers.map((l) => l.id));
  once("Connection", p.connections.map((c) => c.id));
  const placed = once("Placed equipment", p.placements.map((x) => x.equipmentId));
  const types = new Map(p.equipment.map((e) => [e.id, e.type]));
  for (const e of p.equipment) {
    if (!typeDef(e.type)) out.push(`${e.tag || e.id}: unknown equipment type "${e.type}".`);
    if (!placed.has(e.id)) out.push(`${e.tag || e.id} is not on any sheet.`);
  }
  for (const x of p.placements) {
    if (!eq.has(x.equipmentId)) out.push(`A placement refers to unknown equipment "${x.equipmentId}".`);
    if (!sheets.has(x.sheetId)) out.push(`A placement refers to unknown sheet "${x.sheetId}".`);
    if (!layers.has(x.layerId)) out.push(`A placement refers to unknown layer "${x.layerId}".`);
  }
  const sheetOf = new Map(p.placements.map((x) => [x.equipmentId, x.sheetId]));
  for (const c of p.connections) {
    for (const end of [c.a, c.b]) {
      const type = types.get(end.equipmentId);
      if (type === undefined) out.push(`Connection "${c.id}" refers to unknown equipment.`);
      else if (type === "busbar" ? end.term !== "bar" : !typeDef(type)?.terms.some((t) => t.id === end.term)) out.push(`Connection "${c.id}" refers to unknown terminal "${end.term}".`);
    }
    if (sheetOf.get(c.a.equipmentId) !== sheetOf.get(c.b.equipmentId)) out.push(`Connection "${c.id}" joins two sheets.`);
  }
  return out;
}

export const serializeEditorProject = (p: EditorProject) => JSON.stringify(p, null, 1);
