/**
 * The equipment lines of the SLD: one line per item (transformer, incomer and bus coupler ACB, outgoing breaker, CT, relay, starter,
 * VFD, spare-run provision, PROFINET switches). Shared by the equipment workbook and the BOQ matrix. Pure data, no Excel code.
 */
import { acbMfmSwitches, profinetSparePorts, profinetSwitches } from "./design-basis";
import type { SldModel } from "./sld";

export const CATEGORIES = ["Transformer", "Incomer ACB", "Bus coupler ACB", "Outgoing breaker", "Outgoing breaker (PMCC/IMCC feeders)", "CT", "Relay", "MFM", "Starter", "VFD", "Spare cable run", "PROFINET switch", "ACB / MFM switch"] as const;
export type Category = (typeof CATEGORIES)[number];

/** A CT whose primary is not known yet: breaker below 100 A, or no breaker selected. Counted, so that no feeder is without one. */
export const CT_OPEN = "CT, primary to be defined";

const MFM = "Multifunction meter (Ethernet)"; // one per incomer and one per outgoing (user)

export interface EquipmentLine {
  set: number;
  section: string;
  tag: string;
  feeder: string;
  category: Category;
  spec: string;
  /** Rating in A (kVA for a transformer); blank when the item has none. */
  rating: number | "";
  qty: number;
  duty: "Working" | "Standby" | "Common";
  note: string;
}

/** One line per equipment item of the SLD (the data behind the three sheets). */
export function equipmentLines(model: SldModel): EquipmentLine[] {
  const out: EquipmentLine[] = [];
  const b = model.basis;
  const ct = (a?: number) => (a ? `CT ${a}/${b.ct.meteringSecondaryA}/${b.ct.protectionSecondaryA}, class ${b.ct.meteringClass} / ${b.ct.protectionClass}` : "");
  const ctLine = (a?: number) => (a ? { spec: ct(a), rating: a, note: "" } : { spec: CT_OPEN, rating: "" as const, note: "The CT list starts at 100 A" });
  for (const set of model.sets) {
    for (const sec of set.sections) {
      out.push({ set: set.index, section: sec.name, tag: "", feeder: `Transformer ${sec.name}`, category: "Transformer", spec: `${model.voltageV === 433 ? "6.6/0.415 kV" : `to ${model.voltageV} V`} transformer`, rating: model.ratingKva, qty: 1, duty: "Common", note: "kVA" });
      if (model.incomerAcbA) out.push({ set: set.index, section: sec.name, tag: "", feeder: `Incomer ${sec.name}`, category: "Incomer ACB", spec: "EDO ACB LSIG 4P", rating: model.incomerAcbA, qty: 1, duty: "Common", note: "" });
      if (model.incomerCtA) out.push({ set: set.index, section: sec.name, tag: "", feeder: `Incomer ${sec.name}`, category: "CT", spec: ct(model.incomerCtA), rating: model.incomerCtA, qty: 1, duty: "Common", note: "" });
      out.push({ set: set.index, section: sec.name, tag: "", feeder: `Incomer ${sec.name}`, category: "MFM", spec: MFM, rating: "", qty: 1, duty: "Common", note: "" });
      for (const f of sec.feeders) {
        const duty = f.standby ? "Standby" : "Working";
        const base = { set: set.index, section: sec.name, tag: f.tag ?? "", feeder: f.description, duty } as const;
        if (f.type === "BLOCK") {
          out.push({ ...base, category: "Outgoing breaker (PMCC/IMCC feeders)", spec: "Breaker type to be defined", rating: f.breaker.ratingA ?? "", qty: f.listed ?? f.qty ?? 1, note: f.note ?? "" });
          const each = { ...base, qty: f.listed ?? f.qty ?? 1 };
          out.push({ ...each, category: "CT", ...ctLine(f.ctPrimaryA) }, { ...each, category: "Relay", spec: f.protection.relay, rating: "", note: f.protection.relayUse }, { ...each, category: "MFM", spec: MFM, rating: "", note: "" });
          continue;
        }
        const p = f.protection;
        out.push({
          ...base, category: "Outgoing breaker",
          spec: p.device === "REVIEW" ? "REVIEW (breaker to be selected)" : `${p.device}${p.releaseCode ? " " + p.releaseCode : ""} ${p.poles}P`,
          rating: f.breaker.ratingA ?? "", qty: 1, note: p.note ?? "",
        });
        out.push({ ...base, category: "CT", qty: 1, ...ctLine(f.ctPrimaryA) });
        out.push({ ...base, category: "Relay", spec: p.relay, rating: "", qty: 1, note: p.relayUse });
        out.push({ ...base, category: "MFM", spec: MFM, rating: "", qty: 1, note: "" });
        if (f.type === "VFD") out.push({ ...base, category: "VFD", spec: "VFD", rating: "", qty: 1, note: "Size from the manufacturer's data" });
        else if (f.starter) out.push({ ...base, category: "Starter", spec: f.starter === "DOL" ? "DOL contactor" : f.starter === "Star-delta" ? "Star-delta starter" : f.starter === "Soft starter" ? "Soft starter" : f.starter, rating: "", qty: 1, note: "" });
        if (b.spareRuns > 0) out.push({ ...base, category: "Spare cable run", spec: "Spare run provision (no cable connected)", rating: "", qty: b.spareRuns, note: "" });
      }
    }
    for (const bc of set.couplers) {
      if (model.couplerAcbA) out.push({ set: set.index, section: bc, tag: "", feeder: `Bus coupler ${bc}`, category: "Bus coupler ACB", spec: "EDO ACB LSIG 4P", rating: model.couplerAcbA, qty: 1, duty: "Common", note: "normally open" });
      if (model.couplerCtA) out.push({ set: set.index, section: bc, tag: "", feeder: `Bus coupler ${bc}`, category: "CT", spec: ct(model.couplerCtA), rating: model.couplerCtA, qty: 1, duty: "Common", note: "" });
    }
  }
  // PROFINET switches of each set come last (their quantity formula reads the relay lines above them).
  for (const set of model.sets) {
    const relays = out.filter((l) => l.set === set.index && l.category === "Relay").reduce((n, l) => n + l.qty, 0);
    const sw = profinetSwitches(relays, b);
    if (sw > 0) out.push({ set: set.index, section: "", tag: "", feeder: `PROFINET switches of set ${set.index}`, category: "PROFINET switch", spec: "PROFINET switch", rating: "", qty: sw, duty: "Common", note: `${b.profinetSwitch.ports} ports; ${relays} relays + ${profinetSparePorts(relays, b)} spare ports (${b.profinetSwitch.sparePct} %, rounded up), one port per relay` });
  }
  // The incomer and bus coupler ACBs and the MFMs are on separate switches: (MFMs + ACBs + spare) / ports, per set (user).
  for (const set of model.sets) {
    const mfms = out.filter((l) => l.set === set.index && l.category === "MFM").reduce((n, l) => n + l.qty, 0);
    const acbs = set.sections.length + set.couplers.length; // also when their rating is not known yet
    const n = acbMfmSwitches(mfms + acbs, b);
    if (n.switches > 0) out.push({ set: set.index, section: "", tag: "", feeder: `ACB / MFM switches of set ${set.index}`, category: "ACB / MFM switch", spec: "Ethernet switch for ACBs and MFMs", rating: "", qty: n.switches, duty: "Common", note: `${b.acbMfmSwitch.ports} ports; ${mfms} MFMs (${set.sections.length} incomers, ${mfms - set.sections.length} outgoings) + ${acbs} ACBs (incomers, bus couplers) + ${n.sparePorts} spare ports (${b.acbMfmSwitch.sparePct} %, rounded up)` });
  }
  return out;
}


