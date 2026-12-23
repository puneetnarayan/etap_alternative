import { ctPrimaryFor, currentFor, DEFAULT_MCC_ASSUMPTIONS, selectBreaker, type BreakerSelection, type MccAssumptions } from "./mcc-breaker";
import {
  currentOf, displayCombos, setCapacityKva, sizeLoad, type ComboResult, type LoadType, type RawLoadRow, type Section, type SizedLoad,
  type SizingOptions, type SizingResult,
} from "./transformer-sizing";

/**
 * Single-line-diagram model, one page per set of transformers (docs/sld.md).
 * Pure functions: the page and the PDF draw from this model (sld-svg.ts), and the tests check it by hand.
 * Everything here is a preliminary aid and needs engineering approval.
 */

export interface SldFeeder {
  description: string;
  /** "BLOCK" is a group of the fixed PMCC / IMCC feeders of one rating. */
  type: LoadType | "BLOCK";
  /** Standby (S): drawn, not counted in the sizing; counted only in the "standby ON" check. */
  standby: boolean;
  ratedKw?: number;
  /** Current used for the breaker (A): the rated current if given, else calculated (MCC rules). */
  currentA: number;
  /** Design current (A) = current x design multiplier (1.25). */
  designA: number;
  /** kVA counted in the sizing (0 for standby). */
  kva: number;
  /** kVA of a standby feeder if it were running (for the standby check). */
  standbyKva: number;
  breaker: BreakerSelection;
  /** CT primary (A), secondary 1 A: only where the breaker is an ACB. */
  ctPrimaryA?: number;
  group?: string;
  /** Standby only: the working feeder it replaces when ON (same duty group); undefined when it has no partner. */
  replaces?: string;
  /** Working feeder only: the standby that replaces it when that standby is ON. */
  replacedBy?: string;
  /** For a block: "3 listed, 2 counted". */
  note?: string;
}

export interface SldSection {
  name: string;
  kva: number;
  loadingPct: number;
  withinLimit: boolean;
  /** Standby kVA placed on this section (not in `kva`). */
  standbyKva: number;
  /** kVA of the working feeders on this section that are switched off because their standby is ON. */
  offKva: number;
  kvaWithStandby: number;
  loadingPctWithStandby: number;
  withinLimitWithStandby: boolean;
  feeders: SldFeeder[];
}

export interface SldSet {
  index: number;
  size: number;
  sections: SldSection[];
  kva: number;
  capacityKva: number;
  kvaWithStandby: number;
  withinLimitWithStandby: boolean;
  /** Bus couplers, named as in the report (BC1, BC2 or S2-BC1 ...). */
  couplers: string[];
}

export interface SldOptions {
  /** Incomer ACB rating (A), when the project rule is known. Blank until then. */
  incomerAcbA?: number;
  /** Bus coupler ACB rating (A), when the project rule is known. Blank until then. */
  couplerAcbA?: number;
  mcc?: MccAssumptions;
}

export interface SldModel {
  voltageV: number;
  ratingKva: number;
  /** Transformer secondary rated current (A) at the calculation voltage. */
  ratedCurrentA: number;
  transformers: number;
  layout: number[];
  fits: boolean;
  normalLimit: number;
  contingencyLimit: number;
  incomerAcbA?: number;
  incomerCtA?: number;
  couplerAcbA?: number;
  couplerCtA?: number;
  sets: SldSet[];
  standbyCount: number;
  /** Standby feeders that could not be sized (no kW or amps), listed for review. */
  notes: string[];
}

const key = (g?: string) => (g ?? "").trim().toLowerCase();

function feederOf(l: SizedLoad, mcc: MccAssumptions): SldFeeder {
  const c = currentFor({ type: l.type, kw: l.ratedKw, voltageV: l.voltageV, ratedA: l.amps }, mcc);
  const breaker = selectBreaker(c.designA, { mccb630: mcc.mccb630 });
  return {
    description: l.description, type: l.type, standby: false, ratedKw: l.ratedKw, currentA: c.usedA ?? 0, designA: c.designA ?? 0,
    kva: l.kva, standbyKva: 0, breaker, ctPrimaryA: breaker.kind === "EDO ACB" ? ctPrimaryFor(breaker.ratingA) : undefined, group: l.group,
  };
}

/** The fixed PMCC / IMCC feeders of a section, one entry per rating: "63 A: 3 listed, 2 counted". */
function blocksOf(loads: SizedLoad[]): SldFeeder[] {
  const by = new Map<number, { n: number; counted: number }>();
  for (const l of loads.filter((x) => x.source === "mcc")) {
    const e = by.get(l.amps ?? 0) ?? { n: 0, counted: 0 };
    e.n += 1;
    if (l.kva > 0) e.counted += 1;
    by.set(l.amps ?? 0, e);
  }
  return [...by].sort((a, b) => b[0] - a[0]).map(([amps, e]) => {
    // The block's own breaker is not in the app: shown at the stated rating (next standard size).
    return {
      description: `PMCC/IMCC feeders ${amps} A`, type: "BLOCK" as const, standby: false, currentA: amps, designA: amps, kva: 0, standbyKva: 0,
      breaker: selectBreaker(amps), note: `${e.n} listed, ${e.counted} counted`,
    };
  });
}

/**
 * Build the SLD model from a sizing result. Standby (S) rows are placed on the sections of the chosen combination:
 * on a different section from their working duty partner (the group column), else on the least-loaded section.
 * They are not part of the sizing. When a standby is ON it replaces its working partner (the load of the partner is off), so the
 * "with standby" figures are section kVA + standby kVA - kVA of the partners switched off; a standby with no partner adds its kVA.
 */
export function buildSld(result: SizingResult, rows: readonly RawLoadRow[], opts: SizingOptions, sld: SldOptions = {}): SldModel | null {
  const mcc = sld.mcc ?? DEFAULT_MCC_ASSUMPTIONS;
  const combo: ComboResult | undefined = result.recommended
    ? result.combos.find((c) => c.count === result.recommended!.count)
    : displayCombos(result).at(-1);
  if (!combo) return null;
  const R = combo.chosen.ratingKva;
  const V = result.selectedVoltageV;

  const sets: SldSet[] = combo.sets.map((s) => ({
    index: s.index, size: s.size, kva: s.kva, capacityKva: s.capacityKva, kvaWithStandby: s.kva, withinLimitWithStandby: true,
    couplers: Array.from({ length: s.size - 1 }, (_, i) => `${combo.layout.length > 1 ? `S${s.index}-` : ""}BC${i + 1}`),
    sections: s.sections.map((sec: Section): SldSection => ({
      name: sec.name, kva: sec.kva, loadingPct: sec.loadingPct, withinLimit: sec.withinNormalLimit, standbyKva: 0, offKva: 0, kvaWithStandby: sec.kva,
      loadingPctWithStandby: sec.loadingPct, withinLimitWithStandby: sec.withinNormalLimit,
      feeders: [...sec.loads.filter((l) => l.source !== "mcc").map((l) => feederOf(l, mcc))],
    })),
  }));
  const all = sets.flatMap((s) => s.sections.map((sec) => ({ set: s, sec })));

  // Standby rows at this voltage, sized as if they were working (never in the sizing itself).
  const notes: string[] = [];
  let standbyCount = 0;
  const standby = rows.filter((r) => r.status === "S" && (r.voltageV === undefined || Math.abs(r.voltageV - V) / V <= 0.01));
  const holders = (g: string) => new Set(all.filter(({ sec }) => sec.feeders.some((f) => key(f.group) === g)).map(({ sec }) => sec.name));
  for (const r of standby) {
    const sized = sizeLoad({ ...r, status: "W" }, V, opts);
    if (!("load" in sized)) { notes.push(`${r.description || `Row ${r.rowNumber}`}: not drawn (${sized.issue.message})`); continue; }
    const f = feederOf(sized.load, mcc);
    const g = key(r.group);
    const avoid = g ? holders(g) : new Set<string>();
    // Home set: the set of the working duty partner, when there is one.
    const partnerSet = g ? all.find(({ sec }) => avoid.has(sec.name))?.set : undefined;
    const pool = (partnerSet ? all.filter((x) => x.set === partnerSet) : all);
    const pick = [pool.filter((x) => !avoid.has(x.sec.name)), all.filter((x) => !avoid.has(x.sec.name)), all].find((p) => p.length > 0)!;
    const target = pick.reduce((a, b) => (b.sec.kva + b.sec.standbyKva < a.sec.kva + a.sec.standbyKva - 1e-9 ? b : a));
    const sb: SldFeeder = { ...f, standby: true, kva: 0, standbyKva: sized.load.kva };
    // The standby replaces its working duty partner (same group): the closest in kVA that is not already replaced.
    if (g) {
      const partners = all.flatMap(({ sec }) => sec.feeders.filter((x) => !x.standby && !x.replacedBy && key(x.group) === g).map((x) => ({ sec, x })));
      const best = partners.reduce<(typeof partners)[number] | undefined>((a, b) => (!a || Math.abs(b.x.kva - sized.load.kva) < Math.abs(a.x.kva - sized.load.kva) - 1e-9 ? b : a), undefined);
      if (best) { sb.replaces = best.x.description; best.x.replacedBy = sb.description; best.sec.offKva += best.x.kva; }
    }
    target.sec.feeders.push(sb);
    target.sec.standbyKva += sized.load.kva;
    standbyCount += 1;
  }

  // The "standby ON" check: normal limit per section, and the set capacity (which includes the one-out limit).
  for (const s of sets) {
    for (const sec of s.sections) {
      sec.kvaWithStandby = sec.kva + sec.standbyKva - sec.offKva;
      sec.loadingPctWithStandby = (sec.kvaWithStandby / R) * 100;
      sec.withinLimitWithStandby = sec.kvaWithStandby <= opts.normalLimit * R + 1e-9;
    }
    s.kvaWithStandby = s.sections.reduce((a, x) => a + x.kvaWithStandby, 0);
    s.withinLimitWithStandby = s.sections.every((x) => x.withinLimitWithStandby) && s.kvaWithStandby <= setCapacityKva(s.size, R, opts) + 1e-9;
    s.sections.forEach((sec, i) => { sec.feeders.push(...blocksOf(combo.sets[s.index - 1].sections[i].loads)); });
  }

  return {
    voltageV: V, ratingKva: R, ratedCurrentA: currentOf(R, opts.calculationVoltageV[V] ?? V), transformers: combo.count, layout: combo.layout,
    fits: combo.fits, normalLimit: opts.normalLimit, contingencyLimit: opts.contingencyLimit,
    incomerAcbA: sld.incomerAcbA, incomerCtA: ctPrimaryFor(sld.incomerAcbA), couplerAcbA: sld.couplerAcbA, couplerCtA: ctPrimaryFor(sld.couplerAcbA),
    sets, standbyCount, notes,
  };
}
