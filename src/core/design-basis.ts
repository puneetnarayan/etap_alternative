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
  /** A DOL motor above this size (kW) is taken as a soft-starter motor when no starter method is given (as the BOM does). */
  softStarterAboveKw: 200,
  /** Motor feeders are 3P, all other outgoing feeders 4P (user). */
  motorPoles: 3,
  feederPoles: 4,
  /** CT: primary / metering secondary / protection secondary, with classes (user). */
  ct: { meteringSecondaryA: 1, protectionSecondaryA: 1, meteringClass: "0.5", protectionClass: "5P20" },
  /** Spare cable runs provided in the outgoing panel in addition to the calculated runs (no cable connected). */
  spareRuns: 1,
  /** Incomer and bus coupler ACB (A) by transformer rating (kVA) at the 415 / 433 V level (user). Other ratings: to be provided. */
  incomerAcbByKva: { 2000: 3200, 2500: 3600 } as Record<number, number>,
} as const;

/** Incomer / bus coupler ACB rating (A) for a transformer, or undefined when the project rule gives none (e.g. 690 V). */
export function incomerRuleA(ratingKva: number, voltageV: number): number | undefined {
  if (Math.round(voltageV) !== 433 && Math.round(voltageV) !== 415) return undefined;
  return DESIGN_BASIS.incomerAcbByKva[ratingKva];
}
