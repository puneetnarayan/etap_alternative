import type { DrawNotes } from "./equipment-show";
import type { TrafoData } from "./plant";
import { ctPrimaryFor, currentFor, DEFAULT_MCC_ASSUMPTIONS, selectBreaker, type BreakerSelection, type MccAssumptions } from "./mcc-breaker";
import { DEFAULT_DESIGN_BASIS, incomerRuleA, type DesignBasisSettings, type StarterMethod } from "./design-basis";
import { parseStarter, protectionFor, startingCurrentA, starterFor, type Protection } from "./protection";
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
  /** Row of the load list this feeder comes from (1-based); absent for the PMCC/IMCC blocks. */
  rowNumber?: number;
  description: string;
  /** "BLOCK" is a group of the fixed PMCC / IMCC feeders of one rating. */
  type: LoadType | "BLOCK";
  /** Standby (S): drawn, not counted in the sizing; counted only in the "standby ON" check. */
  standby: boolean;
  ratedKw?: number;
  /** Current entered in the load list (A), when given (it wins over the calculation from kW). */
  ratedAmps?: number;
  /** Current used for the breaker (A): the rated current if given, else calculated (MCC rules). */
  currentA: number;
  /** Design current (A) = current x design multiplier (1.25). */
  designA: number;
  /** kVA counted in the sizing (0 for standby). */
  kva: number;
  /** kVA of a standby feeder if it were running (for the standby check). */
  standbyKva: number;
  breaker: BreakerSelection;
  /** Equipment tag from the load list, when given. */
  tag?: string;
  /** Starter method of a motor (explicit column, else DOL; soft starter above 200 kW); none for a feeder. */
  starter?: StarterMethod;
  /** Device, release, poles, relay and CT (design basis). */
  protection: Protection;
  /** Starting current (A) and multiple of the full-load current; motors on DOL, star-delta or soft starter only. */
  starting?: { a: number; multiple: number };
  /** CT primary (A), secondaries 1 A / 1 A: from the breaker rating, 100 A and above. */
  ctPrimaryA?: number;
  group?: string;
  /** Standby only: the working feeder it replaces when ON (same duty group); undefined when it has no partner. */
  replaces?: string;
  /** Working feeder only: the standby that replaces it when that standby is ON. */
  replacedBy?: string;
  /** For a block: "3 listed, 2 counted". */
  note?: string;
  /** Number of units counted in the loading (1 for a normal feeder; the counted number for a PMCC/IMCC block of one rating). */
  qty?: number;
  /** For a block: number of PMCC/IMCC feeders listed (including the ones that carry no load in the sizing). */
  listed?: number;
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
  /** Incomer ACB rating (A); default from the design-basis rule by transformer rating, blank when the rule gives none. */
  incomerAcbA?: number;
  /** Bus coupler ACB rating (A); same default as the incomer. */
  couplerAcbA?: number;
  mcc?: MccAssumptions;
  /** Design-basis settings (starting multiples, thresholds, poles, CT classes, spare runs, incomer rule); defaults when omitted. */
  basis?: DesignBasisSettings;
}

export interface SldModel {
  /** Design-basis settings used to build this model (read by the drawing and the workbooks). */
  basis: DesignBasisSettings;
  voltageV: number;
  /** Secondary voltage shown and used for the currents (V): 415 V design voltage for the 433 V level. */
  secondaryV: number;
  ratingKva: number;
  /** Transformer secondary rated current (A) at the secondary voltage. */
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
  /** What the user typed for the transformers (ECR page), by bus section name. Text for the drawing only. */
  trafos?: Record<string, TrafoData>;
  /** Equipment data chosen by the user for the drawing (equipment-show.ts). */
  equipNotes?: DrawNotes;
}

/** The typed details of one transformer as lines for the drawing; what is not given is left out. */
export function trafoText(m: Pick<SldModel, "trafos" | "secondaryV">, bus: string) {
  const d = m.trafos?.[bus] ?? {}, t = (s?: string) => (s ?? "").replace(/\s+/g, " ").trim();
  const ratio = t(d.ratio), vector = t(d.vector);
  return {
    tag: t(d.tag), vector, make: t(d.make), remarks: t(d.remarks), z: t(d.impedance).replace(/\s*%$/, ""),
    ratio: ratio ? (/[a-z]$/i.test(ratio) ? ratio : `Ratio ${ratio}`) : `6.6/${(m.secondaryV / 1000).toFixed(3)} kV`,
    /** The second style draws delta / earthed star: right for a blank or a D..yn vector group only. */
    deltaStar: !vector || /^D\s*yn/i.test(vector),
  };
}
/** Text in lines of at most `n` characters; what does not fit in `max` lines ends with "...". */
export function textLines(s: string, n: number, max: number): string[] {
  const out: string[] = [];
  for (let w of s.split(" ").filter(Boolean)) {
    const last = out.length - 1;
    if (last >= 0 && out[last].length + 1 + w.length <= n) { out[last] += ` ${w}`; continue; }
    while (w.length > n) { out.push(w.slice(0, n)); w = w.slice(n); }
    if (w) out.push(w);
  }
  return out.length <= max ? out : [...out.slice(0, max - 1), `${out[max - 1].slice(0, n - 3)}...`];
}

const key = (g?: string) => (g ?? "").trim().toLowerCase();

function feederOf(l: SizedLoad, mcc: MccAssumptions, raw: RawLoadRow | undefined, notes: string[], b: DesignBasisSettings): SldFeeder {
  const c = currentFor({ type: l.type, kw: l.ratedKw, voltageV: l.voltageV, ratedA: l.amps }, mcc);
  const breaker = selectBreaker(c.designA, { mccb630: mcc.mccb630 });
  const explicit = parseStarter(raw?.starter);
  if (raw?.starter && !explicit) notes.push(`${l.description}: starter method "${raw.starter}" not recognised, default used`);
  const starter = starterFor(l.type, l.ratedKw, explicit, b);
  const protection = protectionFor(starter, l.ratedKw, breaker, b);
  return {
    rowNumber: l.rowNumber, description: l.description, type: l.type, standby: false, ratedKw: l.ratedKw, ratedAmps: l.amps, currentA: c.usedA ?? 0, designA: c.designA ?? 0,
    kva: l.kva, standbyKva: 0, breaker, tag: raw?.tag, starter, protection, starting: startingCurrentA(starter, c.usedA ?? 0, b),
    ctPrimaryA: protection.ctPrimaryA, group: l.group,
  };
}

/** The fixed PMCC / IMCC feeders of a section, one entry per rating: "63 A: 3 listed, 2 counted". */
function blocksOf(loads: SizedLoad[], b: DesignBasisSettings): SldFeeder[] {
  const by = new Map<number, { n: number; counted: number; kva: number }>();
  for (const l of loads.filter((x) => x.source === "mcc")) {
    const e = by.get(l.amps ?? 0) ?? { n: 0, counted: 0, kva: 0 };
    e.n += 1;
    if (l.kva > 0) e.counted += 1;
    e.kva += l.kva;
    by.set(l.amps ?? 0, e);
  }
  return [...by].sort((a, b) => b[0] - a[0]).map(([amps, e]) => {
    // The block's own breaker is not in the app: shown at the stated rating (next standard size).
    const protection = protectionFor(undefined, undefined, selectBreaker(amps), b); // each of them has a CT and an MPR, as every feeder (user)
    return {
      description: `PMCC/IMCC feeders ${amps} A`, type: "BLOCK" as const, standby: false, ratedAmps: amps, currentA: amps, designA: amps, kva: e.kva, standbyKva: 0,
      breaker: selectBreaker(amps), note: `${e.n} listed, ${e.counted} counted`, qty: e.counted, listed: e.n,
      protection, ctPrimaryA: protection.ctPrimaryA,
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
  const basis = sld.basis ?? DEFAULT_DESIGN_BASIS;
  const combo: ComboResult | undefined = result.recommended
    ? result.combos.find((c) => c.count === result.recommended!.count)
    : displayCombos(result).at(-1);
  if (!combo) return null;
  const R = combo.chosen.ratingKva;
  const V = result.selectedVoltageV;
  const secondaryV = Math.round(V) === 433 ? mcc.calcVoltage433 : V;
  const rawByRow = new Map(rows.map((r) => [r.rowNumber, r]));
  const notes: string[] = [];

  const sets: SldSet[] = combo.sets.map((s) => ({
    index: s.index, size: s.size, kva: s.kva, capacityKva: s.capacityKva, kvaWithStandby: s.kva, withinLimitWithStandby: true,
    couplers: Array.from({ length: s.size - 1 }, (_, i) => `${combo.layout.length > 1 ? `S${s.index}-` : ""}BC${i + 1}`),
    sections: s.sections.map((sec: Section): SldSection => ({
      name: sec.name, kva: sec.kva, loadingPct: sec.loadingPct, withinLimit: sec.withinNormalLimit, standbyKva: 0, offKva: 0, kvaWithStandby: sec.kva,
      loadingPctWithStandby: sec.loadingPct, withinLimitWithStandby: sec.withinNormalLimit,
      feeders: [...sec.loads.filter((l) => l.source !== "mcc").map((l) => feederOf(l, mcc, rawByRow.get(l.rowNumber), notes, basis))],
    })),
  }));
  const all = sets.flatMap((s) => s.sections.map((sec) => ({ set: s, sec })));

  // Standby rows at this voltage, sized as if they were working (never in the sizing itself).
  let standbyCount = 0;
  const standby = rows.filter((r) => r.status === "S" && (r.voltageV === undefined || Math.abs(r.voltageV - V) / V <= 0.01));
  const holders = (g: string) => new Set(all.filter(({ sec }) => sec.feeders.some((f) => key(f.group) === g)).map(({ sec }) => sec.name));
  for (const r of standby) {
    const sized = sizeLoad({ ...r, status: "W" }, V, opts);
    if (!("load" in sized)) { notes.push(`${r.description || `Row ${r.rowNumber}`}: not drawn (${sized.issue.message})`); continue; }
    const f = feederOf(sized.load, mcc, r, notes, basis);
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
    s.sections.forEach((sec, i) => { sec.feeders.push(...blocksOf(combo.sets[s.index - 1].sections[i].loads, basis)); });
  }

  // Incomer and bus coupler: the user's rule by transformer rating (2000 kVA: 3200 A, 2500 kVA: 3600 A) unless given; blank otherwise.
  const incomerAcbA = sld.incomerAcbA ?? incomerRuleA(R, V, basis);
  const couplerAcbA = sld.couplerAcbA ?? incomerRuleA(R, V, basis);
  return {
    basis, voltageV: V, secondaryV, ratingKva: R, ratedCurrentA: currentOf(R, secondaryV), transformers: combo.count, layout: combo.layout,
    fits: combo.fits, normalLimit: opts.normalLimit, contingencyLimit: opts.contingencyLimit,
    incomerAcbA, incomerCtA: ctPrimaryFor(incomerAcbA), couplerAcbA, couplerCtA: ctPrimaryFor(couplerAcbA),
    sets, standbyCount, notes,
  };
}
