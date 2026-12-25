"use client";

import { useEffect, useMemo, useState } from "react";
import { buildSld, parseLoadSheet, trafoKey, voltageLevels, PANEL_OPTIONS, type SizingOptions, type SldModel } from "@/core";
import type { MccAssumptions } from "@/core/mcc-breaker";
import type { DesignBasisSettings } from "@/core/design-basis";
import type { StoredLoadList } from "./loadListStore";
import { loadSizing } from "./sizingStore";
import { here, usePlant } from "./projects/store";
import { sizeCached } from "./sizeCached";

export const SLD_FALLBACK_OPTIONS: SizingOptions = PANEL_OPTIONS;

/**
 * The one place that turns the load list, the Transformer sizing settings (kept for this tab) and the design basis into the SLD
 * model. The SLD page and the shell (badges, dashboard) use the same combination, so they always show the same data.
 * `enabled` false returns nothing and does no work. `refreshKey` re-reads the stored sizing settings when it changes.
 */
export function useSldModel(a: { loadList: StoredLoadList | null; assumptions: MccAssumptions; basis: DesignBasisSettings; enabled?: boolean; refreshKey?: string }) {
  const { loadList, assumptions, basis, enabled = true, refreshKey } = a;
  const parsed = useMemo(() => (enabled && loadList ? parseLoadSheet(loadList.sheet) : null), [enabled, loadList]);
  const rows = parsed && parsed.errors.length === 0 ? parsed.rows : null;
  const [stored, setStored] = useState<{ opts: SizingOptions; voltages: number[] } | null>(null);
  const [voltage, setVoltage] = useState<number | null>(null);
  useEffect(() => { if (enabled) setStored(loadSizing()); }, [enabled, refreshKey]);

  const opts = stored?.opts ?? SLD_FALLBACK_OPTIONS;
  const levels = useMemo(() => voltageLevels(rows ?? [], stored?.voltages), [rows, stored]);
  const V = voltage !== null && levels.includes(voltage) ? voltage : levels[0];

  const { ecr, pmcc } = here(usePlant()), typed = ecr?.trafos, id = pmcc?.id;
  const plain: SldModel | null = useMemo(() => {
    if (!rows) return null;
    // 690 V uses the 4000 kVA transformer only (the sizing page's own rule), whatever rating the page held.
    const result = sizeCached(rows, V, opts);
    return buildSld(result, rows, opts, { mcc: assumptions, basis });
  }, [rows, V, opts, assumptions, basis]);
  // The transformer details typed on the ECR page go on the drawing.
  const model = useMemo(() => plain && typed && id ? { ...plain, trafos: Object.fromEntries(plain.sets.flatMap((s) => s.sections).flatMap((x) => { const d = typed[trafoKey(id, plain.voltageV, x.name)]; return d ? [[x.name, d]] : []; })) } : plain, [plain, typed, id]);

  return { parsed, rows, stored, levels, V, setVoltage, model };
}
