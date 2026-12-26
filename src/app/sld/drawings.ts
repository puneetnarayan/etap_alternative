import { drawSet, fmtInt, fmtPct, renderImccSvg, type DesignBasisSettings, type DrawNotes, type HvData, type ImccDesignSet, type SldModel, type SldStyle, type SldSvg } from "@/core";

/** One drawing of a load list: a transformer set (PMCC) or one IMCC. Used below the load list and in the drawing's own browser tab. */
export interface Drawing { key: number; label: string; note: string; rows: Set<number>; draw: () => SldSvg }

export const pmccDrawings = (model: SldModel | null, o: { style: SldStyle; hv: HvData }): Drawing[] => (model?.sets ?? []).map((s) => ({
  key: s.index, label: `Set ${s.index}`, note: `${s.size} x ${fmtInt(model!.ratingKva)} kVA, load ${fmtInt(s.kva)} of ${fmtInt(s.capacityKva)} kVA`,
  rows: new Set(s.sections.flatMap((x) => x.feeders.flatMap((f) => f.rowNumber ?? []))), draw: () => drawSet(model!, s, o),
}));

export const imccDrawings = (design: ImccDesignSet | null, basis: DesignBasisSettings, notes?: DrawNotes): Drawing[] => (design?.imccs ?? []).map((m) => ({
  key: m.index, label: m.tag, note: `${m.bus.loads.length} feeders, design ${fmtInt(m.bus.designA)} A${m.loading === undefined ? "" : ` = ${fmtPct(m.loading * 100)} % of ${fmtInt(m.incomer1.ratingA!)} A`}`,
  rows: new Set(m.bus.loads.flatMap((l) => l.load.srcRow ?? [])), draw: () => renderImccSvg(m, { voltageV: design!.voltageV, basis, notes }),
}));
