import type { FeederRow } from "./feeder-rows";
import type { Ecr, EcrSummary, TrafoData } from "./plant";

/**
 * Equipment data of an ECR (docs/equipment.md): one item per transformer, PMCC / IMCC and other panel, with typed details beside what the sizing and
 * the layout app give. Nothing is calculated from the typed details.
 * Keys of the typed details (`Ecr.equip`): t|<transformer key>, p|<PMCC id>, i|<IMCC list id>|<number>, l|<tag in the layout app>;
 * of a feeder b (breaker), m (motor), d (VFD or soft starter), c (CT and relay), each |<panel id>|<position> (feeder-rows.ts).
 */
export type FeederKind = "breaker" | "motor" | "drive" | "ct";
export type EquipKind = "trafo" | "panel" | "other" | FeederKind;
export interface EquipField { id: string; title: string; section: "Rating" | "Construction" | "Make and documents" | "Own fields"; width: number; /** Counted as missing while blank. */ needed?: boolean; hint?: string }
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
  breaker: [
    make, { id: "model", title: "Model", section: "Make and documents", width: 80, needed: true }, { id: "rating", title: "Nameplate rating (A)", section: "Rating", width: 182, hint: "Compared with the breaker of the design" }, { id: "icu", title: "Breaking capacity (kA)", section: "Rating", width: 197, needed: true, hint: "Typed only: the app has no fault level, so it does not check it." }, ...docs,
  ],
  motor: [
    make, { id: "kw", title: "Nameplate kW", section: "Rating", width: 124, hint: "Compared with the load list" }, { id: "amps", title: "Nameplate current (A)", section: "Rating", width: 189, needed: true, hint: "Marked when it is above the current that the design uses. The design does not change." }, { id: "speed", title: "Speed (rpm)", section: "Rating", width: 116, needed: true }, { id: "eff", title: "Efficiency (%)", section: "Rating", width: 138, hint: "Typed only. The design uses the value of the design basis." }, { id: "pf", title: "Power factor", section: "Rating", width: 124, hint: "Typed only. The design uses the value of the design basis." }, { id: "frame", title: "Frame size", section: "Construction", width: 109 }, ip, weight, ...docs,
  ],
  drive: [
    make, { id: "model", title: "Model", section: "Make and documents", width: 80, needed: true }, { id: "amps", title: "Rated current (A)", section: "Rating", width: 160, needed: true, hint: "Marked when it is below the motor current that the design uses" }, ip, weight, ...docs,
  ],
  ct: [
    { ...make, title: "CT make" }, { id: "model", title: "CT model", section: "Make and documents", width: 94 }, { id: "ctratio", title: "CT ratio fitted", section: "Rating", width: 146, needed: true, hint: "Its primary is compared with the CT of the design" }, { id: "ctclass", title: "CT class", section: "Rating", width: 94 }, { id: "burden", title: "Burden (VA)", section: "Rating", width: 116 }, { id: "mprmake", title: "MPR make", section: "Make and documents", width: 94, needed: true }, { id: "mprmodel", title: "MPR model", section: "Make and documents", width: 102, needed: true }, ...docs,
  ],
};
const SORT: Record<FeederKind, string> = { breaker: "b", motor: "m", drive: "d", ct: "c" };
const KIND_OF = Object.fromEntries(Object.entries(SORT).map(([k, v]) => [v, k])) as Record<string, FeederKind | undefined>;
/** Read-only columns of the feeder kinds: ids of `EquipItem.calc`. */
const at = (id: string, title: string, width: number) => ({ id, title, width });
const [TAG, LOAD, PLACE, DUTY, KW, AMPS, START, BREAKER] = [at("tag", "Tag", 90), at("load", "Load", 190), at("place", "Panel / bus", 125), at("duty", "Duty", 75), at("kw", "Load kW", 88), at("amps", "Design current (A)", 150), at("starter", "Started by", 105), at("breaker", "Breaker in the design", 175)];
export const FEEDER_GIVEN: Record<FeederKind, { id: string; title: string; width: number }[]> = {
  breaker: [TAG, LOAD, PLACE, DUTY, AMPS, BREAKER], motor: [TAG, LOAD, PLACE, DUTY, KW, AMPS, START], drive: [TAG, LOAD, PLACE, KW, AMPS, START], ct: [TAG, LOAD, PLACE, BREAKER, at("ct", "CT in the design", 140)],
};
export const isFeederKind = (k: EquipKind): k is FeederKind => k in SORT;
export const EQUIP_IDS = new Set(Object.values(EQUIP_FIELDS).flat().map((f) => f.id));
/** Fields that the user added (equipment-library.ts). */
export const isOwnField = (id: string) => /^x_[a-z0-9]{1,24}$/.test(id);
/** `lib`: the entry of the library that an item was filled from. */
const allowed = (id: string) => EQUIP_IDS.has(id) || id === "lib" || isOwnField(id);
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
  /** Why no details can be typed now (the tag has to be put right first). */ locked?: string;
  typed: Record<string, string>; missing: string[]; /** Typed values that do not agree with the calculation, by field. */ differs: Record<string, string>;
  state: "missing" | "complete" | "checked";
}
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const num = (t: string | undefined) => { const m = /^\s*(\d[\d,]*(?:\.\d+)?)\s*(kva|mva)?\s*$/i.exec(t ?? ""); return m ? Number(m[1].replace(/,/g, "")) * (/mva/i.test(m[2] ?? "") ? 1000 : 1) : undefined; };
export const sizeText = (l?: LayoutItem) => (l && l.w && l.d && l.h ? [l.w, l.d, l.h].map(int).join(" × ") : "");
export const stateText = (i: EquipItem) => (i.gone ? "not in the design" : i.locked ? "tag needed" : i.missing.length ? `${i.missing.length} missing` : i.state);
/** The number that a typed value starts with: "400/1/1" is 400, "1,250 A" is 1250. */
const lead = (t: string | undefined) => { const m = /^\s*(\d[\d,]*(?:\.\d+)?)/.exec(t ?? ""); return m ? Number(m[1].replace(/,/g, "")) : undefined; };
const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** A PMCC, PCC or IMCC of the layout app: these belong to the panels of the design. */
export const isLvPanel = (l: LayoutItem) => l.kind === "panels" && /^(pmcc|pcc|imcc)$/i.test(l.type.trim());

export const typedOf = (e: Pick<Ecr, "trafos" | "equip">, key: string): Record<string, string> => ({ ...(e.equip?.[key] ?? {}), ...(key.startsWith("t|") ? (e.trafos[key.slice(2)] as Record<string, string> | undefined) ?? {} : {}) });

/** Name of an item by its key alone, also when the design does not have it any more. */
export function keyLabel(ecr: Ecr, key: string): string {
  const [sort, a, ...rest] = key.split("|"), id = rest.join("|"), tag = (x: string) => [...ecr.pmccs, ...ecr.imccs].find((p) => p.id === x)?.tag ?? "";
  if (sort === "l") return key.slice(2);
  if (sort === "p") return tag(a) || key;
  if (sort === "i") return `${tag(a) || "IMCC"}, no. ${id}`;
  if (sort === "t") return ecr.trafos[key.slice(2)]?.tag || `${tag(a)} ${rest[1] ?? ""}`.trim() || key;
  return id.startsWith("=") ? id.slice(1).toUpperCase() : `${tag(a)} ${id.startsWith("@out") ? "outgoing to IMCC" : id.startsWith("@bc") ? "bus coupler" : "incomer"} ${rest.at(-1)}`.trim();
}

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
  for (const l of layout) if (l.kind === "panels" && !isLvPanel(l)) put(`l|${l.tag}`, "other", l.tag, { type: l.type, service: l.service }, l);
  // Feeders: the results of the design, one item per equipment of the position.
  const feeder = (kind: FeederKind, r: FeederRow, n: number) => {
    const key = r.id ? `${SORT[kind]}|${r.panel}|${r.id}` : `x|${SORT[kind]}|${n}`;
    if (used.has(key)) return;
    put(key, kind, r.tag || r.load, { tag: r.tag, load: r.load, place: r.place, duty: r.duty, kw: r.kw === undefined ? "" : String(r.kw), amps: r.amps === undefined ? "" : r.amps.toFixed(1), starter: r.starter, breaker: r.breaker, ct: r.ct ?? "", relay: r.relay });
    const i = out.at(-1)!, t = i.typed, plus = (id: string, bad: boolean, text: string) => { if (bad) i.differs[id] = text; };
    if (r.problem) { i.locked = r.problem; i.missing = []; i.state = "missing"; i.differs = { _tag: r.problem }; return; }
    if (kind === "ct" && !r.relay) { i.missing = i.missing.filter((x) => !x.startsWith("MPR")); if (!i.missing.length) i.state = t.checked?.trim() ? "checked" : "complete"; }
    const v = (id: string) => lead(t[id]) ?? NaN, A = r.amps ?? NaN;
    if (kind === "breaker") plus("rating", v("rating") !== r.breakerA && !isNaN(v("rating")) && r.breakerA !== undefined, `The design has ${r.breakerA} A`);
    if (kind === "motor") { plus("kw", !isNaN(v("kw")) && r.kw !== undefined && v("kw") !== r.kw, `The load list has ${r.kw} kW`); plus("amps", v("amps") > A + 0.05, `Above the ${A.toFixed(1)} A that the design uses`); }
    if (kind === "drive") plus("amps", v("amps") < A - 0.05, `Below the ${A.toFixed(1)} A that the design uses`);
    if (kind === "ct") plus("ctratio", !isNaN(v("ctratio")) && r.ctA !== undefined && v("ctratio") !== r.ctA, `The design has ${r.ct}`);
  };
  s.feeders.forEach((r, n) => { feeder("breaker", r, n); if (r.motor) feeder("motor", r, n); if (r.drive) feeder("drive", r, n); if (r.ct !== undefined) feeder("ct", r, n); });
  // Details of something that is not there any more stay in view until the user clears them.
  for (const [k, v] of Object.entries(ecr.equip ?? {})) {
    if (used.has(k) || !Object.values(v).some(Boolean)) continue;
    const [sort, a, b] = [k[0], ...k.slice(2).split("|")];
    const fk = KIND_OF[sort];
    if (fk) { const p = [...ecr.pmccs, ...ecr.imccs].find((x) => x.id === a), id = k.split("|").slice(2).join("|"), tag = id.startsWith("=") ? id.slice(1).toUpperCase() : ""; put(k, fk, tag || id.replace(/^@/, "").replace(/\|/g, " "), { tag, load: tag ? "" : id.startsWith("@out") ? "Outgoing to an IMCC" : id.startsWith("@bc") ? "Bus coupler" : "Incomer", place: p?.tag ?? "" }, undefined, true); }
    else if (sort === "t") { const at = k.slice(2).split("|"); put(k, "trafo", `${pmcc(at[0])} ${at[2] ?? ""}`.trim() || k, { pmcc: pmcc(at[0]), bus: at[2] ?? "", kva: "", feeds: "" }, undefined, true); }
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
  return (ecr.shared?.items ?? []).filter((l) => isLvPanel(l) && !got.has(l.tag));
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
    if (!allowed(e.id)) continue;
    const old = typedOf({ equip, trafos }, e.key);
    if ((old[e.id] ?? "") === (e.value.trim() ? e.value.slice(0, 200) : "")) continue;
    write(e.key, e.id, e.value);
    if (e.id !== "checked" && e.id !== "lib" && old.checked && !checked.has(e.key)) write(e.key, "checked", ""); // it was checked with the old value
    // A transformer of the layout app gets its place in the design: what was typed for it comes along.
    const from = `l|${(ecr.shared?.items ?? []).find((l) => l.kind === "transformers" && same(l.tag, e.value))?.tag ?? ""}`;
    if (e.id === "tag" && e.key.startsWith("t|") && equip[from]) { for (const [id, v] of Object.entries(equip[from])) if (!typedOf({ equip, trafos }, e.key)[id]) write(e.key, id, v); delete equip[from]; }
  }
  for (const k of new Set(edits.map((e) => e.key))) if (equip[k]?.lib && Object.keys(typedOf({ equip, trafos }, k)).length === 1) delete equip[k]; // all values cleared: no link either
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
  for (const [k, v] of Object.entries(o).slice(0, 40_000)) {
    if (!/^[tpilbmdc]\|./.test(k) || k.length > 200 || !v || typeof v !== "object") continue;
    const n = Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => allowed(e[0]) && typeof e[1] === "string" && e[1].trim() !== "").map(([id, t]) => [id, t.slice(0, 200)]));
    if (Object.keys(n).length) out[k] = n;
  }
  return out;
}

/* ---- Excel out and back ---- */
export const EQUIP_KINDS: { kind: EquipKind; sheet: string }[] = [{ kind: "trafo", sheet: "Transformers" }, { kind: "panel", sheet: "PMCC and IMCC" }, { kind: "other", sheet: "Other panels" }, { kind: "breaker", sheet: "Breakers" }, { kind: "motor", sheet: "Motors" }, { kind: "drive", sheet: "VFD and soft starters" }, { kind: "ct", sheet: "CT and MPR" }];
export const KEY_TITLE = "Key (do not change)";
/** The changed cells of a workbook that was made by `equipmentWorkbookBuffer`. Rows are found by their key, columns by their title. */
export function readEquipment(sheets: readonly { sheet: string; data: readonly (readonly unknown[])[] }[], items: readonly EquipItem[], fields: (k: EquipKind) => readonly EquipField[] = (k) => EQUIP_FIELDS[k]): { edits: EquipEdit[]; cleared: number; unknown: number; /** Changed rows whose tag has to be put right first. */ locked: number } | { error: string } {
  const edits: EquipEdit[] = []; let cleared = 0, unknown = 0, locked = 0, found = false;
  for (const { kind, sheet } of EQUIP_KINDS) {
    const rows = sheets.find((s) => s.sheet === sheet)?.data ?? [], h = rows.findIndex((r) => r.some((c) => c === KEY_TITLE));
    if (h < 0) continue;
    found = true;
    const col = (t: string) => rows[h].findIndex((c) => String(c ?? "").trim() === t), k = col(KEY_TITLE), cols = fields(kind).map((f) => ({ id: f.id, at: col(f.title) })).filter((c) => c.at >= 0);
    for (const r of rows.slice(h + 1)) {
      const key = String(r[k] ?? ""), item = items.find((i) => i.key === key && i.kind === kind);
      if (!item) { if (key || r.some((c) => c !== null && c !== "")) unknown++; continue; }
      let shut = false;
      for (const c of cols) {
        if (c.id === "tag" && key.startsWith("l|")) continue;
        const x = r[c.at], value = (x instanceof Date ? x.toISOString().slice(0, 10) : String(x ?? "")).trim().slice(0, 200), old = item.typed[c.id] ?? "";
        if (value === old.trim()) continue;
        if (item.locked) { shut = true; continue; }
        if (!value) cleared++;
        edits.push({ key, id: c.id, value });
      }
      if (shut) locked++;
    }
  }
  return found ? { edits, cleared, unknown, locked } : { error: "This is not an equipment file of this app: no sheet has the key column. Use “Excel” to get the file, change it and bring it back." };
}
