import { feederRowsOf, type FeederRow } from "./feeder-rows";
import { sanitizeEquip, type LayoutItem } from "./equipment";
import { DEFAULT_DESIGN_BASIS, type DesignBasisSettings } from "./design-basis";
import { INCOMER_ACB_OPTIONS, DEFAULT_ACB_MAX_LOADING, DEFAULT_INCOMER_ACB_A, appendFeedersToSheet, designImccs, imccFeederRows, type ImccDesignSet, type ImccFeederRow } from "./imcc";
import { parseImccLoadList } from "./imcc-import";
import { imccSupply } from "./imcc-supply";
import type { ColumnDefs } from "./load-grid";
import { DEFAULT_MCC_ASSUMPTIONS, type MccAssumptions } from "./mcc-breaker";
import { buildSld, type SldModel } from "./sld";
import { DEFAULT_OPTIONS, STANDARD_MCC_FEEDERS, STANDARD_RATINGS_KVA, parseLoadSheet, sizeTransformers, type RawLoadRow, type SizingOptions } from "./transformer-sizing";

/**
 * Projects / departments -> ECR (electrical control room) -> PMCC and IMCC load lists and transformers (docs/projects.md).
 * Pure functions on plain data: the browser store and the pages use them, the tests check them.
 */
export interface PanelList { fileName: string; sheet: unknown[][]; edited?: boolean; columns?: ColumnDefs }
export interface PanelSizing { opts: SizingOptions; voltages: number[] }
export interface PmccPanel { id: string; tag: string; list: PanelList | null; sizing: PanelSizing | null; /** HV side texts of the second SLD style. */ hv?: Record<string, string> }
/** One IMCC load list. It gives as many IMCCs as its loads need. */
export interface ImccPanel { id: string; tag: string; list: PanelList | null; /** Maximum loading (fraction). */ acb?: number; /** Default incomer ACB (A). */ inc?: number; /** Own ACB of single IMCCs of this list, 1 = its first. */ own?: Record<string, number> }
/** Typed in by the user; nothing is assumed or calculated from it. */
export interface TrafoData { tag?: string; ratio?: string; vector?: string; impedance?: string; make?: string; remarks?: string }
export interface Ecr {
  id: string; name: string;
  /** Switch "Automatic PMCC feeders". */
  auto: boolean;
  pmccs: PmccPanel[]; imccs: ImccPanel[];
  /** Which PMCC feeds Incomer 1 and 2, by `feedKey`. Not given: the first PMCC. */
  feeds: Record<string, [string?, string?]>;
  /** By `trafoKey`. */
  trafos: Record<string, TrafoData>;
  /** Further typed details of the equipment, by item (equipment.ts). */
  equip?: Record<string, Record<string, string>>;
  /** From the database: the department, and what the layout app has for this ECR. Read only. */
  shared?: { department: string; /** The layout app uses it: it is renamed and removed there. */ layout: boolean; trafos: { tag: string; type: string; rating: string; feeds: string }[]; items?: LayoutItem[] };
}
export interface PlantProject { id: string; name: string; /** The practice project with the sample files. */ practice?: boolean; modifiedAt: string; /** In this browser only: a copy was put into the database. */ moved?: boolean; /** When it was last saved to a file. */ savedAt?: string; ecrs: Ecr[] }

/** Projects ("j") and ECRs ("e") have the kind of number that the database and the layout app use. */
export const newKey = (prefix: string) => prefix === "j" || prefix === "e" ? (globalThis.crypto?.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16 >> (Number(c) / 4))).toString(16))) : `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
/** First free name: PMCC-01, PMCC-02 ... */
export function nextTag(prefix: string, used: readonly string[]): string {
  const have = new Set(used.map((u) => u.trim().toLowerCase()));
  for (let i = 1; ; i++) { const t = `${prefix}-${String(i).padStart(2, "0")}`; if (!have.has(t.toLowerCase())) return t; }
}
export const newPmcc = (ecr: Ecr, list: PanelList | null = null): PmccPanel => ({ id: newKey("p"), tag: nextTag("PMCC", ecr.pmccs.map((x) => x.tag)), list, sizing: null });
export const newImcc = (ecr: Ecr, list: PanelList | null = null): ImccPanel => ({ id: newKey("i"), tag: nextTag("IMCC list", ecr.imccs.map((x) => x.tag)), list });
export const newEcr = (name: string): Ecr => ({ id: newKey("e"), name, auto: true, pmccs: [], imccs: [], feeds: {}, trafos: {} });
export const newProject = (name: string, ecrs: Ecr[] = []): PlantProject => ({ id: newKey("j"), name, modifiedAt: new Date().toISOString(), ecrs });

export const feedKey = (imccPanel: string, index: number) => `${imccPanel}:${index}`;
export const trafoKey = (pmcc: string, voltageV: number, bus: string) => `${pmcc}|${voltageV}|${bus}`;
/** The PMCC that feeds an incomer: the chosen one while it exists, else the first. */
export function pmccOf(ecr: Pick<Ecr, "pmccs" | "feeds">, imccPanel: string, index: number, incomer: 1 | 2): string | undefined {
  const id = ecr.feeds[feedKey(imccPanel, index)]?.[incomer - 1];
  return id !== undefined && ecr.pmccs.some((p) => p.id === id) ? id : ecr.pmccs[0]?.id;
}

/** A copy with new ids, so that it lives beside the original. */
export function copyEcr(ecr: Ecr, name = ecr.name): Ecr {
  const ids = new Map([...ecr.pmccs.map((p) => [p.id, newKey("p")] as const), ...ecr.imccs.map((p) => [p.id, newKey("i")] as const)]);
  const id = (x: string) => ids.get(x) ?? x;
  const item = (k: string) => k.split("|").map(id).join("|");
  return {
    ...structuredClone(ecr), shared: undefined, id: newKey("e"), name,
    pmccs: ecr.pmccs.map((p) => ({ ...structuredClone(p), id: id(p.id) })), imccs: ecr.imccs.map((p) => ({ ...structuredClone(p), id: id(p.id) })),
    feeds: Object.fromEntries(Object.entries(ecr.feeds).map(([k, v]) => { const at = k.lastIndexOf(":"); return [`${id(k.slice(0, at))}${k.slice(at)}`, v.map((x) => (x ? id(x) : x)) as [string?, string?]]; })),
    trafos: Object.fromEntries(Object.entries(ecr.trafos).map(([k, v]) => { const at = k.indexOf("|"); return [`${id(k.slice(0, at))}${k.slice(at)}`, { ...v }]; })),
    equip: Object.fromEntries(Object.entries(ecr.equip ?? {}).filter(([k]) => !k.startsWith("l|")).map(([k, v]) => [item(k), { ...v }])), // the copy has no layout
  };
}
export const copyProject = (p: PlantProject, name: string): PlantProject => ({ ...p, practice: undefined, moved: undefined, savedAt: undefined, id: newKey("j"), name, modifiedAt: new Date().toISOString(), ecrs: p.ecrs.map((e) => copyEcr(e)) });

/** Takes a panel out of an ECR, with the feeds and transformer data that belong to it. */
export function takePanel(ecr: Ecr, id: string): Ecr {
  const drop = <T,>(o: Record<string, T>, sep: string) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith(id + sep)));
  return { ...ecr, pmccs: ecr.pmccs.filter((p) => p.id !== id), imccs: ecr.imccs.filter((p) => p.id !== id), feeds: drop(ecr.feeds, ":"), trafos: drop(ecr.trafos, "|"), equip: Object.fromEntries(Object.entries(ecr.equip ?? {}).filter(([k]) => k.startsWith("l|") || k.split("|")[1] !== id)) };
}
/**
 * Puts a copy of a panel of `from` into `to` (PMCC: with its transformer data; IMCC: fed from the first PMCC there).
 * `newId`: a change can be applied more than once (on screen and to the stored version); the caller then makes the id once.
 */
export function putPanel(from: Ecr, id: string, to: Ecr, newId = newKey("p")): Ecr {
  const free = (tag: string, prefix: string, used: string[]) => (used.some((u) => u.toLowerCase() === tag.toLowerCase()) ? nextTag(prefix, used) : tag);
  const p = from.pmccs.find((x) => x.id === id), i = from.imccs.find((x) => x.id === id);
  const equip = { ...(to.equip ?? {}), ...Object.fromEntries(Object.entries(from.equip ?? {}).filter(([k]) => !k.startsWith("l|") && !k.includes("|@out|") && k.split("|")[1] === id).map(([k, v]) => { const [sort, , ...rest] = k.split("|"); return [[sort, newId, ...rest].join("|"), { ...v }]; })) };
  if (p) {
    const n = { ...structuredClone(p), id: newId, tag: free(p.tag, "PMCC", to.pmccs.map((x) => x.tag)) };
    const mine = Object.entries(from.trafos).filter(([k]) => k.startsWith(`${id}|`)).map(([k, v]) => [n.id + k.slice(id.length), { ...v }] as const);
    return { ...to, pmccs: [...to.pmccs, n], trafos: { ...to.trafos, ...Object.fromEntries(mine) }, equip };
  }
  return i ? { ...to, equip, imccs: [...to.imccs, { ...structuredClone(i), id: newId, tag: free(i.tag, "IMCC list", to.imccs.map((x) => x.tag)) }] } : to;
}

/* -------------------------------- calculation ------------------------------- */

export interface PanelDesign { panel: ImccPanel; set: ImccDesignSet | null; errors: string[] }
const read = new WeakMap<unknown[][], ReturnType<typeof parseImccLoadList>>();
const loadsOf = (sheet: unknown[][]) => { let r = read.get(sheet); if (!r) read.set(sheet, (r = parseImccLoadList(sheet))); return r; };

/** The IMCCs of every list of an ECR, numbered through: the second list goes on where the first one ends. */
export function designEcr(imccs: readonly ImccPanel[], a: MccAssumptions): PanelDesign[] {
  let first = 1;
  return imccs.map((panel) => {
    if (!panel.list) return { panel, set: null, errors: [] };
    const { loads, errors } = loadsOf(panel.list.sheet);
    if (errors.length) return { panel, set: null, errors };
    const set = designImccs(loads, a, { acbMaxLoading: panel.acb ?? DEFAULT_ACB_MAX_LOADING, maxIncomerA: panel.inc ?? DEFAULT_INCOMER_ACB_A, ownIncomerA: panel.own ?? {}, firstNumber: first });
    first += set.imccs.length;
    return { panel, set, errors: [] };
  });
}
/** One row per IMCC incomer with the PMCC that feeds it. */
export interface EcrFeeder extends ImccFeederRow { panel: string; index: number; pmcc?: string }
export function ecrFeeders(ecr: Pick<Ecr, "pmccs" | "feeds">, designs: readonly PanelDesign[]): EcrFeeder[] {
  return designs.flatMap(({ panel, set }) => (set ? imccFeederRows(set).map((r) => {
    const index = set.imccs.find((i) => i.tag === r.imccTag)!.index;
    return { ...r, panel: panel.id, index, pmcc: pmccOf(ecr, panel.id, index, r.incomer) };
  }) : []));
}

/** The voltage levels a PMCC is calculated for: the chosen ones that the list has, else 433 V, else the lowest. */
export function voltageLevels(rows: readonly RawLoadRow[], chosen: readonly number[] = []): number[] {
  const present = [...new Set(rows.map((r) => r.voltageV).filter((v): v is number => v !== undefined))].sort((x, y) => x - y);
  const c = chosen.filter((v) => present.includes(v));
  return c.length > 0 ? c : present.includes(433) || present.length === 0 ? [433] : [present[0]];
}
export const PANEL_OPTIONS: SizingOptions = { ...DEFAULT_OPTIONS, ratingsKva: [2000], mccFeeders: STANDARD_MCC_FEEDERS };

export interface TrafoRow { key: string; pmcc: string; voltageV: number; set: number; bus: string; /** Undefined: details typed for a transformer that the design no longer has. */ ratingKva?: number; kva?: number; loadingPct?: number; within?: boolean }
export interface PmccSummary {
  id: string; tag: string; fileName?: string; error?: string; transformers: number; /** "9 × 2,000" per voltage level. */ groups: { voltageV: number; count: number; ratingKva: number }[]; sets: number;
  kva: number; /** Highest load of a set / its capacity (%). */ worstPct?: number; fits: boolean;
  /** Outgoings to IMCC incomers. */ outgoings: number;
  /** Load (kVA) of IMCCs whose Incomer 2 is here and Incomer 1 on another PMCC. Not in `kva`: it comes when that PMCC fails. */ alternateKva: number;
}
export interface ImccSummary { panel: string; index: number; tag: string; incomerA: number; workingA: number; designA: number; loading?: number; limit: number; feeds: { pmcc?: string; bus?: string; voltageV?: number; missing?: string }[]; sameBus: boolean; issues: number }
/** A load of a load list that is on no bus of the design. */
export interface OffLoad { panel: string; row: number; tag: string; load: string; duty: string; kw?: number; amps?: number; voltageV?: number; why: string }
export interface EcrSummary { pmccs: PmccSummary[]; imccs: ImccSummary[]; imccErrors: { panel: string; text: string }[]; trafos: TrafoRow[]; /** Breaker positions with their load, breaker, CT and relay. */ feeders: FeederRow[]; off: OffLoad[]; fixedFeeders: number; kva: number; worstPct?: number; checks: string[]; status: "empty" | "over" | "check" | "ok" }

export function summarizeEcr(ecr: Ecr, a: MccAssumptions = DEFAULT_MCC_ASSUMPTIONS, basis: DesignBasisSettings = DEFAULT_DESIGN_BASIS): EcrSummary {
  const designs = designEcr(ecr.imccs, a), feeders = ecr.auto ? ecrFeeders(ecr, designs) : [], checks: string[] = [], off: OffLoad[] = [];
  const models = new Map<string, SldModel[]>();
  const trafos: TrafoRow[] = [];
  const pmccs = ecr.pmccs.map((p): PmccSummary => {
    const mine = feeders.filter((f) => f.pmcc === p.id);
    const alternateKva = mine.filter((f) => f.incomer === 2 && !mine.some((g) => g.incomer === 1 && g.imccTag === f.imccTag)).reduce((s, f) => s + f.kva, 0);
    const base = { id: p.id, tag: p.tag, fileName: p.list?.fileName, transformers: 0, groups: [], sets: 0, kva: 0, fits: true, outgoings: mine.length, alternateKva };
    if (!p.list) return base;
    const parsed = parseLoadSheet(appendFeedersToSheet(p.list.sheet, mine) as never);
    if (parsed.errors.length) return { ...base, error: parsed.errors.join(" ") };
    const opts = p.sizing?.opts ?? PANEL_OPTIONS;
    const ms = voltageLevels(parsed.rows, p.sizing?.voltages).map((v) => buildSld(sizeTransformers(parsed.rows, v, opts), parsed.rows, opts, { mcc: a, basis })).filter((m): m is SldModel => m !== null);
    models.set(p.id, ms);
    const placed = new Set(ms.flatMap((m) => m.sets.flatMap((s) => s.sections.flatMap((x) => x.feeders.map((f) => f.rowNumber))))), levels = voltageLevels(parsed.rows, p.sizing?.voltages);
    for (const r of parsed.rows) if (r.rowNumber <= p.list.sheet.length && !placed.has(r.rowNumber)) off.push({ panel: p.id, row: r.rowNumber, tag: r.tag?.trim() ?? "", load: r.description, duty: r.status === "S" ? "Standby" : "Working", kw: r.kw, amps: r.amps, voltageV: r.voltageV,
      why: r.voltageV === undefined ? "No voltage in the load list" : !levels.includes(r.voltageV) ? `${r.voltageV} V: the design of this PMCC has transformers for ${levels.join(" and ")} V only` : "The transformer sizing could not count this load: see the messages there" });
    for (const m of ms) for (const s of m.sets) for (const x of s.sections) trafos.push({ key: trafoKey(p.id, m.voltageV, x.name), pmcc: p.id, voltageV: m.voltageV, set: s.index, bus: x.name, ratingKva: m.ratingKva, kva: x.kva, loadingPct: x.loadingPct, within: x.withinLimit });
    const sets = ms.flatMap((m) => m.sets);
    const fits = ms.every((m) => m.fits);
    if (alternateKva > 0) checks.push(`${p.tag}: ${Math.round(alternateKva)} kVA of IMCC load comes from another PMCC when that one fails. It is not counted here.`);
    return { ...base, transformers: ms.reduce((n, m) => n + m.transformers, 0), groups: ms.map((m) => ({ voltageV: m.voltageV, count: m.transformers, ratingKva: m.ratingKva })), sets: sets.length, kva: sets.reduce((n, s) => n + s.kva, 0), worstPct: sets.length ? Math.max(...sets.map((s) => (s.kva / s.capacityKva) * 100)) : undefined, fits };
  });
  // Details typed for transformers that a changed design no longer has stay visible until the user clears them.
  for (const [key, d] of Object.entries(ecr.trafos)) if (Object.values(d).some(Boolean) && !trafos.some((t) => t.key === key)) { const [pmcc, v, bus] = key.split("|"); if (ecr.pmccs.some((p) => p.id === pmcc)) { trafos.push({ key, pmcc, voltageV: Number(v), set: 0, bus }); checks.push(`${ecr.pmccs.find((p) => p.id === pmcc)!.tag} ${bus}: details are given for a transformer that the design no longer has.`); } }
  const imccs = designs.flatMap(({ panel, set }): ImccSummary[] => {
    if (!set) return [];
    const supplies = new Map(ecr.pmccs.map((p) => [p.id, (models.get(p.id) ?? []).map((m) => imccSupply(set, m, { autoFeeders: ecr.auto, hasPmccList: !!p.list }))]));
    return set.imccs.map((i) => {
      const feeds = ([1, 2] as const).map((n) => {
        const pmcc = pmccOf(ecr, panel.id, i.index, n), all = (supplies.get(pmcc ?? "") ?? []).map((s) => s.find((x) => x.tag === i.tag && x.incomer === n)!);
        const hit = all.find((x) => x.bus);
        return hit ? { pmcc, bus: hit.bus, voltageV: models.get(pmcc!)![all.indexOf(hit)].voltageV } : { pmcc, missing: i.bus.workingA <= 0 ? "no working load" : !pmcc ? "no PMCC in this ECR" : !ecr.auto ? "Automatic PMCC feeders is OFF" : all[0]?.missing ?? "the PMCC has no load list or no result" };
      });
      const same = feeds[0].bus !== undefined && feeds[0].bus === feeds[1].bus && feeds[0].pmcc === feeds[1].pmcc;
      if (same) checks.push(`${i.tag}: both incomers are on the same bus.`);
      feeds.forEach((f, n) => { if (f.missing) checks.push(`${i.tag} Incomer ${n + 1} is not an outgoing of a PMCC: ${f.missing}.`); });
      return { panel: panel.id, index: i.index, tag: i.tag, incomerA: panel.own?.[i.index] ?? set.maxIncomerA, workingA: i.bus.workingA, designA: i.bus.designA, loading: i.loading, limit: i.loadingLimit, feeds, sameBus: same, issues: i.issues.length };
    });
  });
  const imccErrors = designs.filter((d) => d.errors.length).map((d) => ({ panel: d.panel.id, text: d.errors.join(" ") }));
  for (const p of pmccs) { if (p.error) checks.push(`${p.tag}: ${p.error}`); if (!p.fits) checks.push(`${p.tag}: the loads do not fit within the loading limits.`); }
  for (const e of imccErrors) checks.push(`${ecr.imccs.find((p) => p.id === e.panel)!.tag}: ${e.text}`);
  for (const i of imccs) if (i.loading !== undefined && i.loading > i.limit + 1e-9) checks.push(`${i.tag}: incomer loading ${(i.loading * 100).toFixed(1)} % is above the limit.`);
  for (const { panel, set } of designs) if (set && panel.list) {
    const placed = new Set(set.imccs.flatMap((i) => i.bus.loads.map((r) => r.load.srcRow)));
    for (const l of loadsOf(panel.list.sheet).loads) if (!placed.has(l.srcRow)) off.push({ panel: panel.id, row: l.srcRow ?? 0, tag: l.tag ?? "", load: l.description, duty: l.status === "W" ? "Working" : l.status === "S" ? "Standby" : l.status === "SP" ? "Spare" : "No status", kw: l.kw, amps: l.ratedA,
      why: l.status ? "The IMCC design could not place this load: see the messages there" : "No W, S or Spare in the load list, so it is not in the design" });
  }
  const { rows, fixed } = feederRowsOf(ecr, models, designs, feeders, basis);
  const over = pmccs.some((p) => !p.fits) || imccs.some((i) => i.loading !== undefined && i.loading > i.limit + 1e-9);
  const worst = pmccs.map((p) => p.worstPct).filter((x): x is number => x !== undefined);
  const empty = ![...ecr.pmccs, ...ecr.imccs].some((p) => p.list);
  return { pmccs, imccs, imccErrors, trafos, feeders: rows, off, fixedFeeders: fixed, kva: pmccs.reduce((n, p) => n + p.kva, 0), worstPct: worst.length ? Math.max(...worst) : undefined, checks, status: empty ? "empty" : over ? "over" : checks.length ? "check" : "ok" };
}

/* ---------------------------------- file ----------------------------------- */

const FORMAT = "open-power-design-projects";
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 200): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.slice(0, max) : undefined);
const between = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && Number.isFinite(v) && v > min && v <= max ? v : d);

/** Settings of the Transformer sizing page from storage or a file: every value checked, the rest at its default. */
export function sanitizeSizing(raw: unknown): PanelSizing | null {
  const r = obj(raw), o = obj(r.opts);
  if (!r.opts || typeof r.opts !== "object") return null;
  const d = PANEL_OPTIONS, pf = obj(o.powerFactor), cv = obj(o.calculationVoltageV);
  const ratings = arr(o.ratingsKva).filter((x): x is number => (STANDARD_RATINGS_KVA as readonly unknown[]).includes(x)), counts = arr(o.counts).filter((x): x is number => x === 2 || x === 3);
  const v433 = between(cv[433], 0, 1000, 0);
  return {
    voltages: arr(r.voltages).filter((v): v is number => v === 433 || v === 690),
    opts: {
      ...d, efficiency: between(o.efficiency, 0, 1, d.efficiency), normalLimit: between(o.normalLimit, 0, 1, d.normalLimit), contingencyLimit: between(o.contingencyLimit, 0, 1, d.contingencyLimit),
      powerFactor: { DOL: between(pf.DOL, 0, 1, d.powerFactor.DOL), VFD: between(pf.VFD, 0, 1, d.powerFactor.VFD), FEEDER: between(pf.FEEDER, 0, 1, d.powerFactor.FEEDER) },
      ratingsKva: ratings.length ? ratings : d.ratingsKva, counts: counts.length ? counts : d.counts, pairsOnly: o.pairsOnly === true,
      diversityFactor: between(o.diversityFactor, 0, 2, 1), motorLoadFactor: between(o.motorLoadFactor, 0, 1.5, 1), calculationVoltageV: v433 ? { 433: v433 } : {},
      mccFeeders: Array.isArray(o.mccFeeders) ? o.mccFeeders.slice(0, 50).map(obj).filter((f) => between(f.amps, 0, 10_000, 0) > 0 && between(f.count, 0, 1000, 0) > 0).map((f) => ({ amps: f.amps as number, count: Math.floor(f.count as number), counted: Math.min(f.count as number, between(f.counted, -1, 1000, f.count as number)) })) : d.mccFeeders,
    },
  };
}
function sanitizeList(raw: unknown): PanelList | null {
  const r = obj(raw);
  if (!Array.isArray(r.sheet)) return null;
  const cell = (v: unknown) => (typeof v === "string" ? v.slice(0, 2000) : (typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean" ? v : null);
  const columns = Object.fromEntries(Object.entries(obj(r.columns)).map(([k, v]) => { const c = obj(v); return [k, { kind: c.kind === "number" || c.kind === "list" ? c.kind : "text", ...(Array.isArray(c.choices) ? { choices: c.choices.filter((x) => typeof x === "string") } : {}) }]; }));
  return { fileName: text(r.fileName) ?? "load_list.xlsx", sheet: r.sheet.map((x) => arr(x).map(cell)), ...(r.edited === true ? { edited: true } : {}), ...(Object.keys(columns).length ? { columns: columns as ColumnDefs } : {}) };
}
/** IMCC settings from storage or a file; anything unusable is left out, so that the default applies. */
export function sanitizeImccSettings(raw: unknown): Pick<ImccPanel, "acb" | "inc" | "own"> {
  const r = obj(raw), known = (v: unknown) => (INCOMER_ACB_OPTIONS as readonly unknown[]).includes(v);
  const own = Object.fromEntries(Object.entries(obj(r.own)).filter(([k, v]) => Number(k) >= 1 && known(v))) as Record<string, number>;
  return { ...(between(r.acb, 0, 1, 0) ? { acb: r.acb as number } : {}), ...(known(r.inc) ? { inc: r.inc as number } : {}), ...(Object.keys(own).length ? { own } : {}) };
}
const TRAFO_FIELDS = ["tag", "ratio", "vector", "impedance", "make", "remarks"] as const;
const strings = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).filter((e): e is [string, string] => typeof e[1] === "string").map(([k, t]) => [k, t.slice(0, 200)]));

export function sanitizeProject(raw: unknown): PlantProject | null {
  const r = obj(raw), name = text(r.name);
  if (!name || !Array.isArray(r.ecrs)) return null;
  const seen = new Set<string>();
  const id = (v: unknown, prefix: string) => { let k = typeof v === "string" && /^[\w-]{1,60}$/.test(v) ? v : newKey(prefix); if (seen.has(k)) k = newKey(prefix); seen.add(k); return k; };
  const ecrs = r.ecrs.map((x, n): Ecr => {
    const e = obj(x);
    return {
      id: id(e.id, "e"), name: text(e.name) ?? `ECR-${String(n + 1).padStart(2, "0")}`, auto: e.auto !== false,
      pmccs: arr(e.pmccs).map((y, i) => { const p = obj(y), hv = strings(p.hv); return { id: id(p.id, "p"), tag: text(p.tag, 60) ?? `PMCC-${i + 1}`, list: sanitizeList(p.list), sizing: sanitizeSizing(p.sizing), ...(Object.keys(hv).length ? { hv } : {}) }; }),
      imccs: arr(e.imccs).map((y, i) => { const p = obj(y); return { id: id(p.id, "i"), tag: text(p.tag, 60) ?? `IMCC list-${i + 1}`, list: sanitizeList(p.list), ...sanitizeImccSettings(p) }; }),
      feeds: Object.fromEntries(Object.entries(obj(e.feeds)).map(([k, v]) => [k, [0, 1].map((i) => text(arr(v)[i], 60)) as [string?, string?]])),
      trafos: Object.fromEntries(Object.entries(obj(e.trafos)).map(([k, v]) => { const s = strings(v); return [k, Object.fromEntries(TRAFO_FIELDS.filter((f) => s[f]).map((f) => [f, s[f]]))]; })),
      ...((q) => (Object.keys(q).length ? { equip: q } : {}))(sanitizeEquip(e.equip)),
    };
  });
  return { id: id(r.id, "j"), name, ...(r.practice === true ? { practice: true } : {}), modifiedAt: text(r.modifiedAt) ?? new Date().toISOString(), ...(text(r.savedAt) ? { savedAt: text(r.savedAt) } : {}), ecrs };
}
/** `basis` is the design basis in use, so that the file gives the same results elsewhere. */
export const projectFile = (projects: readonly PlantProject[], basis: unknown): string => JSON.stringify({ format: FORMAT, version: 1, basis, projects });
export function parseProjectFile(t: string): { projects: PlantProject[]; basis: unknown } | { error: string } {
  let j: Record<string, unknown>;
  try { j = obj(JSON.parse(t)); } catch { return { error: "This is not a project file (it cannot be read as JSON)." }; }
  if (j.format !== FORMAT) return { error: "This is not an Open Power Design project file." };
  if (j.version !== 1) return { error: "This project file was made by a newer version of the app." };
  const projects = arr(j.projects).map(sanitizeProject).filter((p): p is PlantProject => p !== null);
  return projects.length ? { projects, basis: j.basis } : { error: "The file holds no project." };
}
export const needsSaving = (p: PlantProject) => !p.practice && p.ecrs.length > 0 && (!p.savedAt || p.savedAt < p.modifiedAt);
