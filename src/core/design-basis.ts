/**
 * Central design basis of the 415 V LV module (docs/sld.md). Every project value used by the SLD v2 and the
 * current / protection rules lives here, so it is not hard-coded elsewhere. Values come from the project
 * specification given by the user; where a value is an assumption it says so.
 * Preliminary: needs engineering approval.
 */

export type StarterMethod = "DOL" | "Star-delta" | "Soft starter" | "VFD";

export const DESIGN_BASIS = {
  systemVoltageV: 415,
  frequencyHz: 50,
  /** Motor efficiency and power factor used for every motor (user, no per-motor data yet). */
  motorEfficiency: 0.94,
  motorPf: 0.85,
  /** VFD feeders keep the earlier 0.9 (user). */
  vfdPf: 0.9,
  /** Design current = current x this (user: stays 1.25). */
  designMultiplier: 1.25,
  /** Starting current / full-load current. DOL 6 and star-delta 2.5 are the user's; the soft starter 1.5 is the user's choice, to be checked with the vendor. */
  startingMultiple: { DOL: 6, "Star-delta": 2.5, "Soft starter": 1.5 } as Record<Exclude<StarterMethod, "VFD">, number>,
  /** A motor feeder of this rating (kW) and above gets a thermal-magnetic MCCB, below it an MPCB (user). */
  thermalMagneticMccbFromKw: 100,
  /** Largest MPCB rating (A), user's value. */
  mpcbMaxA: 100,
  /** A DOL motor above this size (kW) is taken as a soft-starter motor when no starter method is given (as the BOM does). */
  softStarterAboveKw: 200,
  /** Motor MPCB / MCCB feeders are 3P; every other outgoing feeder and every ACB (motor ACBs included) is 4P (user). */
  motorPoles: 3,
  feederPoles: 4,
  /** CT: primary / metering secondary / protection secondary, with classes (user). */
  ct: { meteringSecondaryA: 1, protectionSecondaryA: 1, meteringClass: "0.5", protectionClass: "5P20" },
  /** PROFINET switches (user): 24-port switches filled fully; spare = 15 % of the relays, rounded up; no uplink ports (not required, user); counted per transformer set. */
  profinetSwitch: { ports: 24, sparePct: 15 },
  /** Separate Ethernet switches for the ACBs and MFMs (user): (MFMs + ACBs + 20 %) / 24 ports, rounded up; one MFM per incomer and per outgoing, one port per incomer and bus coupler ACB. */
  acbMfmSwitch: { ports: 24, sparePct: 20 },
  /** Spare cable runs provided in the outgoing panel in addition to the calculated runs (no cable connected). */
  spareRuns: 1,
  /** Incomer and bus coupler ACB (A) by transformer rating (kVA) at the 415 / 433 V level (user). Other ratings: to be provided. */
  incomerAcbByKva: { 2000: 3200, 2500: 3600 } as Record<number, number>,
} as const;

/** The design-basis values that the Design basis page can edit (the current basis, pf and efficiency are the shared MCC assumptions). */
export interface DesignBasisSettings {
  startingMultiple: Record<"DOL" | "Star-delta" | "Soft starter", number>;
  thermalMagneticMccbFromKw: number;
  /** Largest MPCB rating (A); a motor below the thermal-magnetic kW limit whose breaker is larger gets a thermal-magnetic MCCB. Undefined: no limit (the user cleared it). */
  mpcbMaxA?: number;
  softStarterAboveKw: number;
  motorPoles: 3 | 4;
  feederPoles: 3 | 4;
  ct: { meteringSecondaryA: number; protectionSecondaryA: number; meteringClass: string; protectionClass: string };
  profinetSwitch: { ports: number; sparePct: number };
  acbMfmSwitch: { ports: number; sparePct: number };
  spareRuns: number;
  /** Incomer and bus coupler ACB (A) by transformer rating (kVA). */
  incomerAcbByKva: Record<number, number>;
}

export const DEFAULT_DESIGN_BASIS: DesignBasisSettings = {
  startingMultiple: { ...DESIGN_BASIS.startingMultiple },
  thermalMagneticMccbFromKw: DESIGN_BASIS.thermalMagneticMccbFromKw,
  mpcbMaxA: DESIGN_BASIS.mpcbMaxA,
  softStarterAboveKw: DESIGN_BASIS.softStarterAboveKw,
  motorPoles: DESIGN_BASIS.motorPoles,
  feederPoles: DESIGN_BASIS.feederPoles,
  ct: { ...DESIGN_BASIS.ct },
  profinetSwitch: { ...DESIGN_BASIS.profinetSwitch },
  acbMfmSwitch: { ...DESIGN_BASIS.acbMfmSwitch },
  spareRuns: DESIGN_BASIS.spareRuns,
  incomerAcbByKva: { ...DESIGN_BASIS.incomerAcbByKva },
};

const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : fallback);
const txt = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() !== "" && v.length <= 12 ? v.trim() : fallback);
const poles = (v: unknown, fallback: 3 | 4): 3 | 4 => (v === 3 || v === 4 ? v : fallback);

/** Read stored or edited settings: every field is checked, anything invalid falls back to the default. */
export function sanitizeDesignBasis(raw: unknown): DesignBasisSettings {
  const d = DEFAULT_DESIGN_BASIS;
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sm = (r.startingMultiple && typeof r.startingMultiple === "object" ? r.startingMultiple : {}) as Record<string, unknown>;
  const ms = (r.acbMfmSwitch && typeof r.acbMfmSwitch === "object" ? r.acbMfmSwitch : {}) as Record<string, unknown>;
  const ps = (r.profinetSwitch && typeof r.profinetSwitch === "object" ? r.profinetSwitch : {}) as Record<string, unknown>;
  const ct = (r.ct && typeof r.ct === "object" ? r.ct : {}) as Record<string, unknown>;
  const rule: Record<number, number> = {};
  if (r.incomerAcbByKva && typeof r.incomerAcbByKva === "object") {
    for (const [k, v] of Object.entries(r.incomerAcbByKva as Record<string, unknown>)) {
      const kva = Number(k);
      if (Number.isFinite(kva) && kva > 0 && typeof v === "number" && Number.isFinite(v) && v > 0) rule[kva] = v;
    }
  } else Object.assign(rule, d.incomerAcbByKva);
  return {
    startingMultiple: {
      DOL: num(sm.DOL, 1, 12, d.startingMultiple.DOL), "Star-delta": num(sm["Star-delta"], 1, 12, d.startingMultiple["Star-delta"]),
      "Soft starter": num(sm["Soft starter"], 1, 12, d.startingMultiple["Soft starter"]),
    },
    thermalMagneticMccbFromKw: num(r.thermalMagneticMccbFromKw, 0.1, 10000, d.thermalMagneticMccbFromKw),
    // key absent: the project default; key present but blank / invalid / 0: no limit
    mpcbMaxA: !("mpcbMaxA" in r) ? d.mpcbMaxA : typeof r.mpcbMaxA === "number" && Number.isFinite(r.mpcbMaxA) && r.mpcbMaxA >= 1 && r.mpcbMaxA <= 10000 ? r.mpcbMaxA : undefined,
    softStarterAboveKw: num(r.softStarterAboveKw, 0.1, 10000, d.softStarterAboveKw),
    motorPoles: poles(r.motorPoles, d.motorPoles), feederPoles: poles(r.feederPoles, d.feederPoles),
    ct: {
      meteringSecondaryA: num(ct.meteringSecondaryA, 1, 5, d.ct.meteringSecondaryA), protectionSecondaryA: num(ct.protectionSecondaryA, 1, 5, d.ct.protectionSecondaryA),
      meteringClass: txt(ct.meteringClass, d.ct.meteringClass), protectionClass: txt(ct.protectionClass, d.ct.protectionClass),
    },
    profinetSwitch: { ports: Math.round(num(ps.ports, 2, 200, d.profinetSwitch.ports)), sparePct: num(ps.sparePct, 0, 90, d.profinetSwitch.sparePct) },
    acbMfmSwitch: { ports: Math.round(num(ms.ports, 2, 200, d.acbMfmSwitch.ports)), sparePct: num(ms.sparePct, 0, 90, d.acbMfmSwitch.sparePct) },
    spareRuns: num(r.spareRuns, 0, 5, d.spareRuns),
    incomerAcbByKva: rule,
  };
}

/** Incomer / bus coupler ACB rating (A) for a transformer, or undefined when the project rule gives none (e.g. 690 V). */
export function incomerRuleA(ratingKva: number, voltageV: number, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): number | undefined {
  if (Math.round(voltageV) !== 433 && Math.round(voltageV) !== 415) return undefined;
  return b.incomerAcbByKva[ratingKva];
}

/** Spare ports for a number of relays: spare share of the relays, rounded up (60 relays, 15 %: 9). */
export function profinetSparePorts(relays: number, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): number {
  return relays > 0 ? Math.ceil((relays * b.profinetSwitch.sparePct) / 100 - 1e-9) : 0;
}

/** PROFINET switches for a number of relays (one port each): (relays + spare) / usable ports, rounded up; 0 for no relays. Example: 60 relays + 9 spare = 69 ports: 3 switches of 24 (24 + 24 + 12 relays). */
export function profinetSwitches(relays: number, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): number {
  return relays > 0 ? Math.ceil((relays + profinetSparePorts(relays, b)) / b.profinetSwitch.ports) : 0;
}

/** Separate switches for the ACBs and MFMs, for a number of devices (MFMs + incomer and bus coupler ACBs): spare ports rounded up, then switches rounded up. */
export function acbMfmSwitches(devices: number, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): { sparePorts: number; switches: number } {
  if (devices <= 0) return { sparePorts: 0, switches: 0 };
  const sparePorts = Math.max(0, Math.ceil((devices * b.acbMfmSwitch.sparePct) / 100 - 1e-9));
  return { sparePorts, switches: Math.ceil((devices + sparePorts) / b.acbMfmSwitch.ports) };
}
