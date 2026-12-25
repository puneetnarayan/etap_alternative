import { DEFAULT_DESIGN_BASIS, profinetSparePorts, profinetSwitches, type DesignBasisSettings } from "./design-basis";
import { loadTypeOf, type ImccDesign, type LoadResult } from "./imcc";
import { RELAY_USE_FEEDER, RELAY_USE_MOTOR, protectionFor } from "./protection";

/**
 * CTs, relays (MPR) and Ethernet switches of an IMCC (user): every motor feeder and every other feeder has CTs and an MPR, standby and
 * spare ones too. The MPRs go to the relay switches, one port each, by the switch rule of the design basis (ports, spare share). The ACBs
 * of the incomers and the bus coupler and the multifunction meters (MFM) are not on them: they have a separate switch, one per IMCC.
 */
export interface FeederMetering { ctPrimaryA?: number; ctText: string; relayUse: string }

export function feederMetering(r: LoadResult, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): FeederMetering {
  const ctPrimaryA = protectionFor(undefined, undefined, r.breaker ?? { kind: "REVIEW", status: "review", message: "" }, b).ctPrimaryA; // the rule of the PMCC: none below 100 A
  return {
    ctPrimaryA, ctText: ctPrimaryA ? `CT ${ctPrimaryA}/${b.ct.meteringSecondaryA}/${b.ct.protectionSecondaryA}` : "CT: TBD",
    relayUse: loadTypeOf(r.load.method) === "DOL" ? RELAY_USE_MOTOR : RELAY_USE_FEEDER, // a VFD protects its own motor
  };
}

export interface ImccNetwork { relays: number; sparePorts: number; portsPerSwitch: number; relaySwitches: number; /** Incomer 1, Incomer 2 and the bus coupler. */ acbs: number; acbMfmSwitches: number }

export function imccNetwork(imcc: ImccDesign, b: DesignBasisSettings = DEFAULT_DESIGN_BASIS): ImccNetwork {
  const relays = imcc.bus.loads.length;
  return { relays, sparePorts: profinetSparePorts(relays, b), portsPerSwitch: b.profinetSwitch.ports, relaySwitches: profinetSwitches(relays, b), acbs: 3, acbMfmSwitches: 1 };
}

export const networkText = (n: ImccNetwork): string =>
  `Ethernet (PROFINET): ${n.relays} MPR + ${n.sparePorts} spare ports = ${n.relaySwitches} switch${n.relaySwitches === 1 ? "" : "es"} of ${n.portsPerSwitch} ports. Separate switch for the ${n.acbs} ACBs and the MFMs: ${n.acbMfmSwitches} (number of MFMs and switch size to be confirmed).`;
