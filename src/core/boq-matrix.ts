/**
 * BOQ matrix data (rating-wise, set-wise, bus-section-wise): the same tables are shown on the SLD page and written as the
 * "BOQ matrix" sheet of the equipment workbook (with SUMIFS formulas). Pure functions over the equipment lines.
 */
import type { EquipmentLine } from "./equipment-lines";
import type { SldModel } from "./sld";

export interface MatrixCol {
  group: string;
  header: string;
  cats: string[];
  spec?: string;
  rating?: number;
  /** Counted per transformer set, not per bus section (Ethernet switches). */
  perSet?: boolean;
}
export interface MatrixRow {
  kind: "row" | "set" | "all";
  set?: number;
  label: string;
  cells: number[];
  total?: number;
}
export interface MatrixTable {
  title: string;
  cols: MatrixCol[];
  withTotal: boolean;
  rows: MatrixRow[];
}

const uniq = <T,>(a: T[], k: (t: T) => string) => [...new Map(a.map((t) => [k(t), t])).values()];
const num = (v: number | "") => (typeof v === "number" ? v : 0);
const BREAKER_ORDER = ["MPCB TM 3P", "MCCB TM 3P", "MCCB LSIG 4P", "EDO ACB LSIG 3P", "EDO ACB LSIG 4P"];

export function boqMatrixTables(model: SldModel, lines: EquipmentLine[]): MatrixTable[] {
  const breakerCols: MatrixCol[] = uniq(lines.filter((l) => l.category === "Outgoing breaker" || l.category === "Outgoing breaker (PMCC/IMCC feeders)"), (l) => `${l.category}|${l.spec}|${l.rating}`)
    .sort((x, y) => {
      const ord = (l: EquipmentLine) => (l.category === "Outgoing breaker" ? (BREAKER_ORDER.indexOf(l.spec) < 0 ? 50 : BREAKER_ORDER.indexOf(l.spec)) : 99);
      return ord(x) - ord(y) || num(x.rating) - num(y.rating);
    })
    .map((l) => ({ group: l.category === "Outgoing breaker" ? l.spec : "PMCC/IMCC feeder breakers", header: l.rating === "" ? "?" : `${l.rating} A`, cats: [l.category], spec: l.spec, rating: l.rating === "" ? undefined : l.rating }));
  const ctCols: MatrixCol[] = uniq(lines.filter((l) => l.category === "CT"), (l) => String(l.rating)).sort((x, y) => num(x.rating) - num(y.rating))
    .map((l) => ({ group: `CT primary/${model.basis.ct.meteringSecondaryA}/${model.basis.ct.protectionSecondaryA}, class ${model.basis.ct.meteringClass} / ${model.basis.ct.protectionClass}`, header: l.rating === "" ? "to be defined" : `${l.rating} A`, cats: ["CT"], ...(l.rating === "" ? { spec: l.spec } : { rating: l.rating }) }));
  const mainCols: MatrixCol[] = [
    ...uniq(lines.filter((l) => l.category === "Transformer"), (l) => String(l.rating)).map((l) => ({ group: "Transformer", header: `${l.rating} kVA`, cats: ["Transformer"], rating: num(l.rating) })),
    ...uniq(lines.filter((l) => l.category === "Incomer ACB"), (l) => String(l.rating)).map((l) => ({ group: "Incomer ACB", header: `${l.rating} A`, cats: ["Incomer ACB"], rating: num(l.rating) })),
    ...uniq(lines.filter((l) => l.category === "Bus coupler ACB"), (l) => String(l.rating)).map((l) => ({ group: "Bus coupler ACB", header: `${l.rating} A`, cats: ["Bus coupler ACB"], rating: num(l.rating) })),
  ];
  const unitCols: MatrixCol[] = [
    ...uniq(lines.filter((l) => l.category === "Relay"), (l) => l.spec).map((l) => ({ group: "Relay", header: l.spec, cats: ["Relay"], spec: l.spec })),
    ...(lines.some((l) => l.category === "MFM") ? [{ group: "MFM", header: "MFM (incomer + outgoing)", cats: ["MFM"] }] : []),
    ...uniq(lines.filter((l) => l.category === "Starter"), (l) => l.spec).map((l) => ({ group: "Starter", header: l.spec, cats: ["Starter"], spec: l.spec })),
    ...(lines.some((l) => l.category === "VFD") ? [{ group: "VFD", header: "VFD", cats: ["VFD"], spec: "VFD" }] : []),
    ...(lines.some((l) => l.category === "PROFINET switch") ? [{ group: "PROFINET switch", header: "PROFINET switch (per set)", cats: ["PROFINET switch"], perSet: true }] : []),
    ...(lines.some((l) => l.category === "ACB / MFM switch") ? [{ group: "ACB / MFM switch", header: "ACB / MFM switch (per set)", cats: ["ACB / MFM switch"], perSet: true }] : []),
  ];

  const build = (title: string, cols: MatrixCol[], withTotal: boolean, withCouplers: boolean): MatrixTable | null => {
    if (cols.length === 0) return null;
    const qty = (c: MatrixCol, set: number, section?: string) =>
      lines.filter((l) => l.set === set && (section === undefined || l.section === section) && c.cats.includes(l.category) && (!c.spec || l.spec === c.spec) && (c.rating === undefined || l.rating === c.rating)).reduce((n, l) => n + l.qty, 0);
    const rows: MatrixRow[] = [];
    const grand = cols.map(() => 0);
    for (const set of model.sets) {
      const names = [...set.sections.map((x) => x.name), ...(withCouplers ? set.couplers : [])];
      const sums = cols.map(() => 0);
      for (const name of names) {
        const cells = cols.map((c, i) => { const q = c.perSet ? 0 : qty(c, set.index, name); sums[i] += q; return q; });
        rows.push({ kind: "row", set: set.index, label: name, cells, total: cells.reduce((a, b) => a + b, 0) });
      }
      const cells = cols.map((c, i) => { const q = c.perSet ? qty(c, set.index) : sums[i]; grand[i] += q; return q; });
      rows.push({ kind: "set", set: set.index, label: `Set ${set.index} total`, cells, total: cells.reduce((a, b) => a + b, 0) });
    }
    rows.push({ kind: "all", label: "All sets", cells: grand, total: grand.reduce((a, b) => a + b, 0) });
    return { title, cols, withTotal, rows };
  };
  return [
    build("1. Outgoing feeder breakers (type and rating)", breakerCols, true, false),
    build("2. Current transformers (primary rating; incomer, bus coupler and outgoing feeders)", ctCols, true, true),
    build("3. Transformers, incomer ACBs and bus coupler ACBs", mainCols, false, true),
    build("4. Relays, MFMs, starters, VFDs and Ethernet switches (no total: different items)", unitCols, false, false),
  ].filter((t): t is MatrixTable => t !== null);
}
