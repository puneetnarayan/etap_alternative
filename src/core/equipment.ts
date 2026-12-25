import type { Ecr, EcrSummary, TrafoData } from "./plant";

/**
 * Equipment data of an ECR (docs/equipment.md): one item per transformer, PMCC / IMCC and other panel, with typed details beside what the sizing and
 * the layout app give. Nothing is calculated from the typed details.
 * Keys of the typed details (`Ecr.equip`): t|<transformer key>, p|<PMCC id>, i|<IMCC list id>|<number>, l|<tag in the layout app>.
 */
export type EquipKind = "trafo" | "panel" | "other";
export interface EquipField { id: string; title: string; section: "Rating" | "Construction" | "Make and documents"; width: number; /** Counted as missing while blank. */ needed?: boolean; hint?: string }
const make: EquipField = { id: "make", title: "Make", section: "Make and documents", width: 110, needed: true };
const docs: EquipField[] = [
  { id: "sheet", title: "Datasheet no. / rev", section: "Make and documents", width: 175, hint: "Where the typed values come from" },
  { id: "checked", title: "Checked by, date", section: "Make and documents", width: 153, hint: "Typed name: the app cannot prove who checked it. It is cleared when another value of the item changes." },
  { id: "remarks", title: "Remarks", section: "Make and documents", width: 180 },
];
const weight: EquipField = { id: "weight", title: "Weight (kg)", section: "Construction", width: 116 };
const ip: EquipField = { id: "ip", title: "IP degree", section: "Construction", width: 102 };
const layoutTag: EquipField = { id: "layout", title: "Tag in layout app", section: "Construction", width: 160, hint: "Your choice: it gives the dimensions" };
export const EQUIP_FIELDS: Record<EquipKind, EquipField[]> = {
  trafo: [
    { id: "tag", title: "Tag", section: "Rating", width: 100, needed: true }, { id: "plate", title: "Nameplate kVA", section: "Rating", width: 131, needed: true, hint: "Compared with the calculated rating" },
    { id: "ratio", title: "Voltage ratio", section: "Rating", width: 131, needed: true }, { id: "vector", title: "Vector group", section: "Rating", width: 124, needed: true }, { id: "impedance", title: "Impedance (%)", section: "Rating", width: 131, needed: true },
    { id: "cooling", title: "Cooling", section: "Rating", width: 87 }, weight, make, ...docs,
  ],
  panel: [
    layoutTag, { id: "busbar", title: "Busbar rating (A)", section: "Rating", width: 160, needed: true }, { id: "withstand", title: "Short-time rating", section: "Rating", width: 160, hint: "As on the nameplate, for example 50 kA / 1 s. Typed only: the app does not calculate or check it." },
    { id: "form", title: "Form of separation", section: "Construction", width: 167 }, { ...ip, needed: true }, { id: "colour", title: "Colour", section: "Construction", width: 90 }, weight, make, ...docs,
  ],
  other: [
    { id: "volt", title: "Rated voltage", section: "Rating", width: 131, needed: true }, { id: "amp", title: "Rated current (A)", section: "Rating", width: 160, needed: true }, { id: "withstand", title: "Short-time rating", section: "Rating", width: 160, hint: "As on the nameplate. Typed only: the app does not calculate or check it." },
    ip, weight, make, ...docs,
  ],
};
export const EQUIP_IDS = new Set(Object.values(EQUIP_FIELDS).flat().map((f) => f.id));
/** These stay where the ECR page and the SLD read them. */
const TRAFO_IDS = ["tag", "ratio", "vector", "impedance", "make", "remarks"] as const;
const inTrafo = (id: string): id is keyof TrafoData => (TRAFO_IDS as readonly string[]).includes(id);

/** What the layout app has for one item. Sizes in mm. */
export interface LayoutItem { kind: "panels" | "transformers"; tag: string; type: string; service: string; feeds: string; w?: number; d?: number; h?: number; floor?: number }
export interface EquipItem {
  key: string; kind: EquipKind;
  /** Name to show; for a transformer the typed tag or its place. */ name: string;
  /** From the calculation or the layout app: read only. */ calc: Record<string, string>;
  layout?: LayoutItem;
  /** Neither the design nor the layout has it now; the details are kept. */ gone?: boolean;
  typed: Record<string, string>; missing: string[]; /** Typed values that do not agree with the calculation, by field. */ differs: Record<string, string>;
  state: "missing" | "complete" | "checked";
}
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const num = (t: string | undefined) => { const m = /^\s*(\d[\d,]*(?:\.\d+)?)\s*(kva|mva)?\s*$/i.exec(t ?? ""); return m ? Number(m[1].replace(/,/g, "")) * (/mva/i.test(m[2] ?? "") ? 1000 : 1) : undefined; };
export const sizeText = (l?: LayoutItem) => (l && l.w && l.d && l.h ? [l.w, l.d, l.h].map(int).join(" × ") : "");
export const stateText = (i: EquipItem) => (i.gone ? "not in the design" : i.missing.length ? `${i.missing.length} missing` : i.state);
const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const isOwn = (l: LayoutItem) => l.kind === "panels" && /^(pmcc|pcc|imcc)$/i.test(l.type.trim());

export const typedOf = (e: Pick<Ecr, "trafos" | "equip">, key: string): Record<string, string> => ({ ...(e.equip?.[key] ?? {}), ...(key.startsWith("t|") ? (e.trafos[key.slice(2)] as Record<string, string> | undefined) ?? {} : {}) });

/** All items of an ECR. `s` gives the transformers and IMCCs of the present design. */
export function equipmentOf(ecr: Ecr, s: EcrSummary): EquipItem[] {
  const layout = ecr.shared?.items ?? [], out: EquipItem[] = [], used = new Set<string>();
  const put = (key: string, kind: EquipKind, name: string, calc: Record<string, string>, l?: LayoutItem, gone?: boolean) => {
    if (used.has(key)) return;
    used.add(key);
    const typed = typedOf(ecr, key), differs: Record<string, string> = {};
    const missing = EQUIP_FIELDS[kind].filter((f) => f.needed && !typed[f.id]?.trim() && !(f.id === "tag" && key.startsWith("l|"))).map((f) => f.title);
    const plate = num(typed.plate), kva = num(calc.kva);
    if (kind === "trafo" && plate !== undefined && kva !== undefined && plate !== kva) differs.plate = `The sizing gives ${int(kva)} kVA`;
    out.push({ key, kind, name, calc, ...(l ? { layout: l } : {}), ...(gone ? { gone } : {}), typed, missing, differs, state: missing.length ? "missing" : typed.checked?.trim() ? "checked" : "complete" });
  };
  const pmcc = (id: string) => ecr.pmccs.find((p) => p.id === id)?.tag ?? "";
  const trafo = (tag?: string) => layout.find((l) => l.kind === "transformers" && same(l.tag, tag)), panel = (tag?: string) => layout.find((l) => l.kind === "panels" && same(l.tag, tag));
  for (const t of s.trafos) put(`t|${t.key}`, "trafo", ecr.trafos[t.key]?.tag || `${pmcc(t.pmcc)} ${t.bus}`, { pmcc: pmcc(t.pmcc), bus: t.bus, kva: t.ratingKva === undefined ? "" : int(t.ratingKva), feeds: "" }, trafo(ecr.trafos[t.key]?.tag), t.ratingKva === undefined);
  const taken = (l: LayoutItem) => s.trafos.some((t) => same(ecr.trafos[t.key]?.tag, l.tag));
  for (const l of layout) if (l.kind === "transformers" && !taken(l)) put(`l|${l.tag}`, "trafo", l.tag, { pmcc: "", bus: "", kva: "", feeds: l.feeds }, l);
  for (const p of ecr.pmccs) { const x = s.pmccs.find((y) => y.id === p.id), k = `p|${p.id}`; put(k, "panel", p.tag, { type: "PMCC", from: p.list?.fileName ?? "", rating: x?.groups.map((g) => `${g.count} × ${int(g.ratingKva)} kVA`).join(" + ") ?? "" }, panel(ecr.equip?.[k]?.layout)); }
  for (const i of s.imccs) { const k = `i|${i.panel}|${i.index}`; put(k, "panel", i.tag, { type: "IMCC", from: ecr.imccs.find((p) => p.id === i.panel)?.list?.fileName ?? "", rating: `Incomer ${int(i.incomerA)} A` }, panel(ecr.equip?.[k]?.layout)); }
  for (const l of layout) if (l.kind === "panels" && !isOwn(l)) put(`l|${l.tag}`, "other", l.tag, { type: l.type, service: l.service }, l);
  // Details of something that is not there any more stay in view until the user clears them.
  for (const [k, v] of Object.entries(ecr.equip ?? {})) {
    if (used.has(k) || !Object.values(v).some(Boolean)) continue;
    const [sort, a, b] = [k[0], ...k.slice(2).split("|")];
    if (sort === "t") { const at = k.slice(2).split("|"); put(k, "trafo", `${pmcc(at[0])} ${at[2] ?? ""}`.trim() || k, { pmcc: pmcc(at[0]), bus: at[2] ?? "", kva: "", feeds: "" }, undefined, true); }
    else if (sort === "i") put(k, "panel", `${ecr.imccs.find((p) => p.id === a)?.tag ?? "IMCC"}, no. ${b}`, { type: "IMCC", from: "", rating: "" }, undefined, true);
    else if (sort === "l") { const l = layout.find((x) => x.tag === k.slice(2)); put(k, v.ratio || v.vector || v.plate || l?.kind === "transformers" ? "trafo" : "other", k.slice(2), { type: "", service: "" }, l, !l); }
  }
  // One panel or transformer of the layout can stand for one item only.
  for (const id of ["tag", "layout"]) {
    const by = new Map<string, EquipItem[]>();
    for (const i of out) { const v = i.typed[id]?.trim().toLowerCase(); if (v) by.set(v, [...(by.get(v) ?? []), i]); }
    for (const l of by.values()) if (l.length > 1) for (const i of l) i.differs[id] = `Given ${l.length} times`;
  }
  for (const i of out) if (i.kind === "panel" && i.typed.layout && !i.layout && layout.length) i.differs.layout ??= "The layout app has no panel with this tag";
  return out;
}
/** PMCCs, IMCCs and transformers of the layout app that no item of the design is matched to. */
export function unmatched(ecr: Ecr, items: readonly EquipItem[]): LayoutItem[] {
  const got = new Set(items.filter((i) => i.kind === "panel").map((i) => i.layout?.tag));
  return (ecr.shared?.items ?? []).filter((l) => isOwn(l) && !got.has(l.tag));
}

export interface EquipEdit { key: string; id: string; value: string }
/** Details of some items as they were, for undo. */
export type EquipSnap = Record<string, { equip?: Record<string, string>; trafo?: TrafoData }>;
/** The change with every value; it can be applied more than once (on screen and to the stored version). */
export function setEquip(ecr: Ecr, edits: readonly EquipEdit[]): Ecr {
  const equip = { ...(ecr.equip ?? {}) }, trafos = { ...ecr.trafos };
  const write = (key: string, id: string, value: string) => {
    const v = value.slice(0, 200), t = key.startsWith("t|") && inTrafo(id), box = (t ? trafos : equip) as Record<string, Record<string, string>>, k = t ? key.slice(2) : key;
    const n = { ...box[k] };
    if (v.trim()) n[id] = v; else delete n[id];
    if (Object.keys(n).length) box[k] = n; else delete box[k];
  };
  const checked = new Set(edits.filter((e) => e.id === "checked").map((e) => e.key));
  for (const e of edits) {
    if (!EQUIP_IDS.has(e.id)) continue;
    const old = typedOf({ equip, trafos }, e.key);
    if ((old[e.id] ?? "") === (e.value.trim() ? e.value.slice(0, 200) : "")) continue;
    write(e.key, e.id, e.value);
    if (e.id !== "checked" && old.checked && !checked.has(e.key)) write(e.key, "checked", ""); // it was checked with the old value
    // A transformer of the layout app gets its place in the design: what was typed for it comes along.
    const from = `l|${(ecr.shared?.items ?? []).find((l) => l.kind === "transformers" && same(l.tag, e.value))?.tag ?? ""}`;
    if (e.id === "tag" && e.key.startsWith("t|") && equip[from]) { for (const [id, v] of Object.entries(equip[from])) if (!typedOf({ equip, trafos }, e.key)[id]) write(e.key, id, v); delete equip[from]; }
  }
  return { ...ecr, equip, trafos };
}
/** The items that differ between two versions, as they are in `a`. */
export function snapEquip(a: Ecr, b: Ecr): EquipSnap {
  const out: EquipSnap = {}, keys = new Set([...Object.keys(a.equip ?? {}), ...Object.keys(b.equip ?? {}), ...Object.keys({ ...a.trafos, ...b.trafos }).map((k) => `t|${k}`)]);
  for (const k of keys) { const t = k.startsWith("t|") ? k.slice(2) : ""; if (a.equip?.[k] !== b.equip?.[k] || (t && a.trafos[t] !== b.trafos[t])) out[k] = { equip: a.equip?.[k], ...(t ? { trafo: a.trafos[t] } : {}) }; }
  return out;
}
export function restoreEquip(ecr: Ecr, snap: EquipSnap): Ecr {
  const equip = { ...(ecr.equip ?? {}) }, trafos = { ...ecr.trafos };
  for (const [k, v] of Object.entries(snap)) { if (v.equip) equip[k] = v.equip; else delete equip[k]; if (k.startsWith("t|")) { if (v.trafo) trafos[k.slice(2)] = v.trafo; else delete trafos[k.slice(2)]; } }
  return { ...ecr, equip, trafos };
}

/** Stored or filed details: known fields only. */
export function sanitizeEquip(raw: unknown): Record<string, Record<string, string>> {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}, out: Record<string, Record<string, string>> = {};
  for (const [k, v] of Object.entries(o).slice(0, 5000)) {
    if (!/^[tpil]\|./.test(k) || k.length > 200 || !v || typeof v !== "object") continue;
    const n = Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => EQUIP_IDS.has(e[0]) && typeof e[1] === "string" && e[1].trim() !== "").map(([id, t]) => [id, t.slice(0, 200)]));
    if (Object.keys(n).length) out[k] = n;
  }
  return out;
}

/* ---- Excel out and back ---- */
export const EQUIP_KINDS: { kind: EquipKind; sheet: string }[] = [{ kind: "trafo", sheet: "Transformers" }, { kind: "panel", sheet: "PMCC and IMCC" }, { kind: "other", sheet: "Other panels" }];
export const KEY_TITLE = "Key (do not change)";
/** The changed cells of a workbook that was made by `equipmentWorkbookBuffer`. Rows are found by their key, columns by their title. */
export function readEquipment(sheets: readonly { sheet: string; data: readonly (readonly unknown[])[] }[], items: readonly EquipItem[]): { edits: EquipEdit[]; cleared: number; unknown: number } | { error: string } {
  const edits: EquipEdit[] = []; let cleared = 0, unknown = 0, found = false;
  for (const { kind, sheet } of EQUIP_KINDS) {
    const rows = sheets.find((s) => s.sheet === sheet)?.data ?? [], h = rows.findIndex((r) => r.some((c) => c === KEY_TITLE));
    if (h < 0) continue;
    found = true;
    const col = (t: string) => rows[h].findIndex((c) => String(c ?? "").trim() === t), k = col(KEY_TITLE), cols = EQUIP_FIELDS[kind].map((f) => ({ id: f.id, at: col(f.title) })).filter((c) => c.at >= 0);
    for (const r of rows.slice(h + 1)) {
      const key = String(r[k] ?? ""), item = items.find((i) => i.key === key && i.kind === kind);
      if (!item) { if (key || r.some((c) => c !== null && c !== "")) unknown++; continue; }
      for (const c of cols) {
        if (c.id === "tag" && key.startsWith("l|")) continue;
        const x = r[c.at], value = (x instanceof Date ? x.toISOString().slice(0, 10) : String(x ?? "")).trim().slice(0, 200), old = item.typed[c.id] ?? "";
        if (value === old.trim()) continue;
        if (!value) cleared++;
        edits.push({ key, id: c.id, value });
      }
    }
  }
  return found ? { edits, cleared, unknown } : { error: "This is not an equipment file of this app: no sheet has the key column. Use “Excel” to get the file, change it and bring it back." };
}
