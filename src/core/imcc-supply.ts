import type { ImccDesignSet } from "./imcc";
import type { SldModel } from "./sld";

/**
 * Where each IMCC incomer is supplied from (user: Incomer 2 of every IMCC has to be an outgoing of the PMCC, like Incomer 1).
 * The outgoings are looked up in the finished PMCC design, not assumed from the switch, so a missing one is always found.
 */
export interface IncomerSupply { tag: string; incomer: 1 | 2; /** PMCC bus section with the outgoing. */ bus?: string; breakerA?: number; standby?: boolean; /** Fed from this other PMCC of the ECR. */ other?: string; /** Why there is no outgoing. */ missing?: string }

export function imccSupply(set: ImccDesignSet, pmcc: SldModel | null, o: { autoFeeders: boolean; hasPmccList: boolean; /** Tag of the PMCC that feeds the incomer when it is not this one. */ otherPmcc?: (imcc: number, incomer: 1 | 2) => string | undefined }): IncomerSupply[] {
  const outgoings = new Map((pmcc?.sets ?? []).flatMap((s) => s.sections.flatMap((x) => x.feeders.map((f) => [f.description, { bus: x.name, f }] as const))));
  return set.imccs.flatMap((i) => ([1, 2] as const).map((incomer): IncomerSupply => {
    const hit = outgoings.get(`${i.tag} Incomer ${incomer}`);
    if (hit) return { tag: i.tag, incomer, bus: hit.bus, breakerA: hit.f.breaker.ratingA, standby: hit.f.standby };
    const other = i.bus.workingA > 0 && o.autoFeeders ? o.otherPmcc?.(i.index, incomer) : undefined;
    if (other) return { tag: i.tag, incomer, other };
    const missing = i.bus.workingA <= 0 ? "the IMCC has no working load, so its current is not known"
      : !o.hasPmccList ? "no PMCC load list is loaded"
      : !o.autoFeeders ? "the switch Automatic PMCC feeders is OFF"
      : !pmcc ? "the PMCC has no result yet; check its load list and the transformer sizing"
      : "not found in the PMCC; check the columns and the voltage of the PMCC load list";
    return { tag: i.tag, incomer, missing };
  }));
}
/** IMCCs whose two incomers are on the same PMCC bus: the alternate supply is then not independent. */
export const sameBus = (s: readonly IncomerSupply[]): string[] =>
  s.filter((x) => x.incomer === 2 && x.bus && s.some((y) => y.tag === x.tag && y.incomer === 1 && y.bus === x.bus)).map((x) => x.tag);
