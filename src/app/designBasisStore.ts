import { DEFAULT_MCC_ASSUMPTIONS, sanitizeDesignBasis, type DesignBasisSettings, type MccAssumptions } from "@/core";

/**
 * The design basis (the shared MCC assumptions and the design-basis settings), kept for this browser tab so that a reload
 * keeps the values edited on the Design basis page. Reads never throw and every value is checked.
 */
const KEY = "opd:design-basis:v1";

export interface StoredBasis { assumptions: MccAssumptions; basis: DesignBasisSettings }

const n = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && Number.isFinite(v) && v > min && v <= max ? v : d);

export function sanitizeAssumptions(raw: unknown): MccAssumptions {
  const d = DEFAULT_MCC_ASSUMPTIONS;
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    pfGeneral: n(r.pfGeneral, 0, 1, d.pfGeneral), pfDol: n(r.pfDol, 0, 1, d.pfDol), pfVfd: n(r.pfVfd, 0, 1, d.pfVfd), efficiency: n(r.efficiency, 0, 1, d.efficiency),
    designMultiplier: n(r.designMultiplier, 0, 3, d.designMultiplier), mccb630: r.mccb630 === true, calcVoltage433: n(r.calcVoltage433, 0, 1000, d.calcVoltage433),
  };
}

export function saveBasis(s: StoredBasis): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ ...s, basis: { ...s.basis, mpcbMaxA: s.basis.mpcbMaxA ?? 0 } })); } // 0 = no limit (undefined would be dropped and read back as the default)
   catch { /* storage unavailable: values last until the page is reloaded */ }
}

export function loadBasis(): StoredBasis | null {
  try {
    const t = sessionStorage.getItem(KEY);
    if (!t) return null;
    const j = JSON.parse(t) as Record<string, unknown>;
    return { assumptions: sanitizeAssumptions(j.assumptions), basis: sanitizeDesignBasis(j.basis) };
  } catch {
    return null;
  }
}
