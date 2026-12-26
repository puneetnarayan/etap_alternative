import type { DesignBasisSettings } from "./design-basis";
import { feederMetering } from "./imcc-network";
import { breakerLabel } from "./mcc-breaker";
import type { Ecr, EcrFeeder, PanelDesign } from "./plant";
import { RELAY_USE_FEEDER } from "./protection";
import type { SldFeeder, SldModel } from "./sld";

/**
 * One row per breaker position of an ECR, with the results that the design already has (docs/equipment.md). Nothing is selected here.
 * `id` names the position within its panel: "=<tag>" for a load of a load list, "@..." for what the app adds (incomers, couplers, outgoings to IMCCs).
 */
export interface FeederRow {
  panel: string; /** Blank: the tag is missing or used twice, so details cannot be kept for it. */ id: string; tag: string; /** Why there is no id. */ problem?: string;
  load: string; place: string; duty: string; motor: boolean; drive: "" | "VFD" | "Soft starter"; starter: string; kw?: number; amps?: number;
  breaker: string; breakerA?: number; /** Undefined: the app has no CT for it. */ ct?: string; ctA?: number; relay: string;
  /** The bus it stands on: `busId` for a PMCC, `imccId` for an IMCC. */ at: string; /** Bus coupler: the other bus. */ to?: string;
}
export const busId = (pmcc: string, voltageV: number, bus: string) => `s|${pmcc}|${voltageV}|${bus}`;
export const imccId = (panel: string, index: number) => `u|${panel}|${index}`;
export const tagId = (tag: string) => `=${tag.replace(/\s+/g, " ").trim().toLowerCase()}`;

export function feederRowsOf(ecr: Pick<Ecr, "pmccs">, models: ReadonlyMap<string, readonly SldModel[]>, designs: readonly PanelDesign[], added: readonly EcrFeeder[], basis: DesignBasisSettings): { rows: FeederRow[]; /** Fixed PMCC / IMCC feeders of the sizing, by PMCC: an allowance without tags. */ fixed: number } {
  const rows: FeederRow[] = [], ratio = (a?: number) => (a ? `${a}/${basis.ct.meteringSecondaryA}/${basis.ct.protectionSecondaryA}` : "TBD");
  let fixed = 0;
  const main = { tag: "", duty: "", motor: false, drive: "" as const, starter: "", relay: "" };
  for (const p of ecr.pmccs) {
    const last = p.list?.sheet.length ?? 0, mine = added.filter((f) => f.pmcc === p.id);
    for (const m of models.get(p.id) ?? []) for (const s of m.sets) {
      const acb = (id: string, load: string, place: string, a: number | undefined, ct: number | undefined, at: string, to?: string) => rows.push({ ...main, at, ...(to ? { to } : {}), panel: p.id, id, load, place, breaker: a ? `${a} A EDO ACB LSIG 4P` : "Not given by the rules", breakerA: a, ct: ratio(ct), ctA: ct });
      for (const x of s.sections) {
        const place = `${p.tag} ${x.name}`, at = busId(p.id, m.voltageV, x.name);
        acb(`@in|${m.voltageV}|${x.name}`, `Incomer ${x.name}`, place, m.incomerAcbA, m.incomerCtA, at);
        for (const f of x.feeders) {
          if (f.type === "BLOCK") { fixed += f.listed ?? 0; continue; }
          const to = (f.rowNumber ?? 0) > last ? mine.find((y) => y.description === f.description) : undefined;
          rows.push({ at, panel: p.id, id: to ? `@out|${to.panel}|${to.index}|${to.incomer}` : "", tag: f.tag?.trim() ?? "", load: f.description, place, duty: f.standby ? "Standby" : "Working", motor: f.type !== "FEEDER", drive: f.starter === "VFD" || f.starter === "Soft starter" ? f.starter : "",
            starter: f.starter ?? "Feeder", kw: f.ratedKw, amps: f.currentA || undefined, ...device(f), ct: ratio(f.ctPrimaryA), ctA: f.ctPrimaryA, relay: f.protection.relayUse });
        }
      }
      s.couplers.forEach((c, n) => acb(`@bc|${m.voltageV}|${c}`, `Bus coupler ${c}`, `${p.tag} ${c}`, m.couplerAcbA, m.couplerCtA, busId(p.id, m.voltageV, s.sections[n].name), busId(p.id, m.voltageV, s.sections[n + 1].name)));
    }
  }
  for (const { panel, set } of designs) for (const i of set?.imccs ?? []) {
    const at = imccId(panel.id, i.index), acb = (id: string, load: string, b: typeof i.coupler) => rows.push({ ...main, at, panel: panel.id, id, load: `${i.tag} ${load}`, place: i.tag, breaker: breakerLabel(b), breakerA: b.ratingA }); // no CT: not covered by the app
    acb(`@in|${i.index}|1`, "incomer ACB 1", i.incomer1); acb(`@in|${i.index}|2`, "incomer ACB 2", i.incomer2); acb(`@bc|${i.index}`, "bus coupler ACB", i.coupler);
    for (const r of i.bus.loads) {
      const l = r.load, spare = l.status === "SP", motor = !!l.method && l.method !== "Feeder", c = feederMetering(r, basis);
      rows.push({ at, panel: panel.id, id: "", tag: l.tag ?? "", load: l.description, place: i.tag, duty: spare ? "Spare" : l.status === "S" ? "Standby" : "Working", motor: motor && !spare, drive: spare ? "" : l.method === "VFD" ? "VFD" : l.method === "SS" ? "Soft starter" : "",
        starter: l.method === "SS" ? "Soft starter" : l.method ?? "", kw: l.kw, amps: r.usedA, breaker: r.breaker ? breakerLabel(r.breaker) : "No rating in the list", breakerA: r.breaker?.ratingA, ct: ratio(c.ctPrimaryA), ctA: c.ctPrimaryA, relay: motor ? c.relayUse : RELAY_USE_FEEDER });
    }
  }
  const count = new Map<string, number>();
  for (const r of rows) if (!r.id && r.tag) count.set(tagId(r.tag), (count.get(tagId(r.tag)) ?? 0) + 1);
  for (const r of rows) {
    if (r.id) continue;
    const n = count.get(tagId(r.tag)) ?? 0;
    if (!r.tag) r.problem = "No tag in the load list. Give the load a tag there: its details are kept by the tag.";
    else if (n > 1) r.problem = `This tag is used ${n} times in this ECR. Every load needs its own tag.`;
    else if (r.tag.length > 100) r.problem = "This tag is longer than 100 characters.";
    else r.id = tagId(r.tag);
  }
  return { rows, fixed };
}
const device = (f: SldFeeder) => ({ breakerA: f.breaker.ratingA, breaker: f.protection.device === "REVIEW" || !f.breaker.ratingA ? "Engineering review required" : `${f.breaker.ratingA} A ${[f.protection.device, f.protection.releaseCode].filter(Boolean).join(" ")} ${f.protection.poles}P` });
