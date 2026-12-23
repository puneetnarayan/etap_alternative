import { ctPrimaryFor, type BreakerSelection, type MccLoadType } from "./mcc-breaker";
import { DEFAULT_DESIGN_BASIS, type DesignBasisSettings, type StarterMethod } from "./design-basis";

/**
 * Protection philosophy per feeder (design basis, docs/sld.md): device, release, poles, starter, relay and CT.
 * Pure functions. LSIG settings, Icu and Ics are not populated (fault data pending): see `Protection.pending`.
 */

/** Read a starter-method text from the load list ("DOL", "Star delta", "Y-D", "Soft starter", "SS", "VFD"); undefined when blank or not recognised. */
export function parseStarter(text: string | undefined): StarterMethod | undefined {
  const t = (text ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (!t) return undefined;
  if (/stardelta|yd|^sd$/.test(t)) return "Star-delta";
  if (/soft|^ss$/.test(t)) return "Soft starter";
  if (/vfd|vsd|inverter/.test(t)) return "VFD";
  if (/dol|direct/.test(t)) return "DOL";
  return undefined;
}

/** Starter method of a load: the explicit one, else VFD for a VFD, DOL for a motor, soft starter above 200 kW (as the BOM does). Feeders have none. */
export function starterFor(type: MccLoadType, kw: number | undefined, explicit?: StarterMethod, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): StarterMethod | undefined {
  if (type === "FEEDER") return undefined;
  if (type === "VFD") return "VFD";
  if (explicit && explicit !== "VFD") return explicit;
  return kw !== undefined && kw > b.softStarterAboveKw ? "Soft starter" : "DOL";
}

export const RELAY = "Motor protection relay (PROFINET)" as const;
export const RELAY_USE_MOTOR = "Motor protection and current to PLC" as const;
export const RELAY_USE_FEEDER = "Current measurement to PLC only" as const;

export type ProtectionDevice = "MPCB" | "MCCB" | "EDO ACB" | "REVIEW";

export interface Protection {
  device: ProtectionDevice;
  release: "Thermal-magnetic" | "Electronic LSIG" | "";
  /** Short release code for the drawing: "TM" or "LSIG". */
  releaseCode: "TM" | "LSIG" | "";
  poles: 3 | 4;
  /** Motor feeders carry a motor protection relay (current and protection); other feeders a relay giving current to the PLC. */
  /** Every feeder has the same device: a motor protection relay on PROFINET (design basis). */
  relay: typeof RELAY;
  /** Motors use its protection and current output; other feeders (and VFD feeders) use it only to measure current and send it to the PLC. */
  relayUse: typeof RELAY_USE_MOTOR | typeof RELAY_USE_FEEDER;
  /** CT primary (A) / metering secondary / protection secondary, e.g. "400/1/1". Undefined below 100 A: the CT ladder starts at 100 A (to be defined). */
  ctRatio?: string;
  ctPrimaryA?: number;
  /** Why the device is only provisional (e.g. motor kW not given). */
  note?: string;
  /** LSIG settings, Icu and Ics are left empty until fault data is available. */
  pending: ["LSIG settings", "Icu", "Ics"];
}

const isMotor = (m: StarterMethod | undefined) => m !== undefined && m !== "VFD";

/**
 * Device by application: motors (DOL, star-delta, soft starter): MPCB below 100 kW, thermal-magnetic MCCB from 100 kW, 3P (a motor ACB is 4P);
 * above 400 A an ACB with LSIG (the user's decision). VFD input and every other feeder: MCCB with electronic LSIG, 4P, ACB above 400 A.
 */
export function protectionFor(starter: StarterMethod | undefined, kw: number | undefined, breaker: BreakerSelection, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): Protection {
  const motor = isMotor(starter);
  const base = { poles: (motor && breaker.kind !== "EDO ACB" ? b.motorPoles : b.feederPoles) as 3 | 4, // an ACB is 4P, motors included (user)
    pending: ["LSIG settings", "Icu", "Ics"] as Protection["pending"] };
  const relay = RELAY;
  const relayUse = motor ? RELAY_USE_MOTOR : RELAY_USE_FEEDER;
  const ratingA = breaker.ratingA;
  const ct = ratingA !== undefined && ratingA >= 100 ? ctPrimaryFor(ratingA) : undefined;
  const ctFields = ct ? { ctPrimaryA: ct, ctRatio: `${ct}/${b.ct.meteringSecondaryA}/${b.ct.protectionSecondaryA}` } : {};
  if (breaker.kind === "REVIEW") return { ...base, device: "REVIEW", release: "", releaseCode: "", relay, relayUse, note: breaker.message };
  if (breaker.kind === "EDO ACB") return { ...base, ...ctFields, device: "EDO ACB", release: "Electronic LSIG", releaseCode: "LSIG", relay, relayUse };
  if (!motor) return { ...base, ...ctFields, device: "MCCB", release: "Electronic LSIG", releaseCode: "LSIG", relay, relayUse };
  if (kw === undefined) {
    return { ...base, ...ctFields, device: "MCCB", release: "Thermal-magnetic", releaseCode: "TM", relay, relayUse, note: "Motor kW not given: MPCB (below the thermal-magnetic MCCB limit) or MCCB to be confirmed" };
  }
  const tooBigForMpcb = b.mpcbMaxA !== undefined && ratingA !== undefined && ratingA > b.mpcbMaxA;
  const mccb = kw >= b.thermalMagneticMccbFromKw || tooBigForMpcb;
  if (mccb && kw < b.thermalMagneticMccbFromKw) {
    return { ...base, ...ctFields, device: "MCCB", release: "Thermal-magnetic", releaseCode: "TM", relay, relayUse, note: `Breaker ${ratingA} A is above the MPCB maximum ${b.mpcbMaxA} A: thermal-magnetic MCCB` };
  }
  return { ...base, ...ctFields, device: mccb ? "MCCB" : "MPCB", release: "Thermal-magnetic", releaseCode: "TM", relay, relayUse };
}

/** Starting current (A) = full-load current x the starting multiple of the starter method; none for a VFD or a feeder. */
export function startingCurrentA(starter: StarterMethod | undefined, fullLoadA: number, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): { a: number; multiple: number } | undefined {
  if (!starter || starter === "VFD" || !(fullLoadA > 0)) return undefined;
  const multiple = b.startingMultiple[starter];
  return { a: fullLoadA * multiple, multiple };
}
