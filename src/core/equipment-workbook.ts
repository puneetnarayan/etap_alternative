/**
 * Panel schedule, equipment schedule and BOQ workbook (real .xlsx, working formulas) for the SLD:
 * one equipment line per item (transformer, incomer and bus coupler ACB, outgoing breaker, CT, relay, starter, VFD, spare-run provision),
 * the panel-wise count per bus section and the BOQ quantities (SUMIFS over the equipment schedule). No cable items: cable sizing is pending.
 * Rules and the design basis: docs/sld.md. Preliminary design: not verified, not approved for construction.
 */
import ExcelJS from "exceljs";
import { DEFAULT_MCC_ASSUMPTIONS, type MccAssumptions } from "./mcc-breaker";
import { stripAuthor } from "./mcc-workbook";
import { profinetSparePorts, profinetSwitches } from "./design-basis";
import type { SldModel } from "./sld";

const INPUT = "FFDDEBF7";
const CALC = "FFE2EFDA";
const SELECT = "FFFFF2CC";
const ORANGE = "FFFFE0B2";
const THIN = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const CENTER = { vertical: "middle" as const, horizontal: "center" as const, wrapText: true };
const LEFT = { vertical: "middle" as const, horizontal: "left" as const, wrapText: true };

const CATEGORIES = ["Transformer", "Incomer ACB", "Bus coupler ACB", "Outgoing breaker", "Outgoing breaker (PMCC/IMCC feeders)", "CT", "Relay", "Starter", "VFD", "Spare cable run", "PROFINET switch"] as const;
type Category = (typeof CATEGORIES)[number];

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
  for (const set of model.sets) {
    for (const sec of set.sections) {
      out.push({ set: set.index, section: sec.name, tag: "", feeder: `Transformer ${sec.name}`, category: "Transformer", spec: `${model.voltageV === 433 ? "6.6/0.415 kV" : `to ${model.voltageV} V`} transformer`, rating: model.ratingKva, qty: 1, duty: "Common", note: "kVA" });
      if (model.incomerAcbA) out.push({ set: set.index, section: sec.name, tag: "", feeder: `Incomer ${sec.name}`, category: "Incomer ACB", spec: "EDO ACB LSIG 4P", rating: model.incomerAcbA, qty: 1, duty: "Common", note: "" });
      if (model.incomerCtA) out.push({ set: set.index, section: sec.name, tag: "", feeder: `Incomer ${sec.name}`, category: "CT", spec: ct(model.incomerCtA), rating: model.incomerCtA, qty: 1, duty: "Common", note: "" });
      for (const f of sec.feeders) {
        const duty = f.standby ? "Standby" : "Working";
        const base = { set: set.index, section: sec.name, tag: f.tag ?? "", feeder: f.description, duty } as const;
        if (f.type === "BLOCK") {
          out.push({ ...base, category: "Outgoing breaker (PMCC/IMCC feeders)", spec: "Breaker type to be defined", rating: f.breaker.ratingA ?? "", qty: f.listed ?? f.qty ?? 1, note: f.note ?? "" });
          continue;
        }
        const p = f.protection;
        out.push({
          ...base, category: "Outgoing breaker",
          spec: p.device === "REVIEW" ? "REVIEW (breaker to be selected)" : `${p.device}${p.releaseCode ? " " + p.releaseCode : ""} ${p.poles}P`,
          rating: f.breaker.ratingA ?? "", qty: 1, note: p.note ?? "",
        });
        if (f.ctPrimaryA) out.push({ ...base, category: "CT", spec: ct(f.ctPrimaryA), rating: f.ctPrimaryA, qty: 1, note: "" });
        out.push({ ...base, category: "Relay", spec: p.relay, rating: "", qty: 1, note: p.relayUse });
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
  return out;
}


export function buildEquipmentWorkbook(model: SldModel, a: MccAssumptions = DEFAULT_MCC_ASSUMPTIONS, o: { sourceName?: string } = {}): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = ""; wb.lastModifiedBy = "";
  wb.calcProperties.fullCalcOnLoad = true;
  const panel = wb.addWorksheet("Panel schedule", { views: [{ showGridLines: false }] });
  const eq = wb.addWorksheet("Equipment schedule", { views: [{ state: "frozen", ySplit: 4, showGridLines: false }] });
  const boq = wb.addWorksheet("BOQ", { views: [{ state: "frozen", ySplit: 4, showGridLines: false }] });
  const mx = wb.addWorksheet("BOQ matrix", { views: [{ showGridLines: false }] });
  const das = wb.addWorksheet("Design assumptions", { views: [{ showGridLines: false }] });
  const notes = wb.addWorksheet("Notes", { views: [{ showGridLines: false }] });

  const cell = (c: ExcelJS.Cell, fill: string | undefined, bold = false, format?: string, left = false) => {
    if (fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    c.border = BORDER; c.alignment = left ? LEFT : CENTER; c.font = { name: "Calibri", size: 11, bold };
    if (format) c.numFmt = format;
  };
  const title = (ws: ExcelJS.Worksheet, t: string, sub: string) => {
    ws.getCell("A1").value = t; ws.getCell("A1").font = { name: "Calibri", bold: true, size: 16 };
    ws.getCell("A2").value = sub; ws.getCell("A2").font = { name: "Calibri", italic: true, size: 11 };
  };
  const SUB = `Source: ${o.sourceName || "load list"}. PRELIMINARY design (not verified, not approved for construction). Blue = input, green = calculated, yellow = preliminary selection. Two decimals by number format.`;

  // ---------------- Equipment schedule ----------------
  const lines = equipmentLines(model);
  title(eq, `Equipment schedule: ${model.transformers} x ${model.ratingKva} kVA, ${model.voltageV} V level`, SUB);
  const EH = ["Set", "Bus section", "Tag", "Feeder / location", "Category", "Specification", "Rating (A; kVA for a transformer)", "Quantity", "Duty", "Note"];
  EH.forEach((h, i) => { const c = eq.getCell(4, i + 1); c.value = h; cell(c, ORANGE, true); });
  const E0 = 5, E1 = 4 + Math.max(lines.length, 1);
  lines.forEach((l, i) => {
    const r = E0 + i;
    const vals: (string | number)[] = [l.set, l.section, l.tag, l.feeder, l.category, l.spec, l.rating, l.qty, l.duty, l.note];
    vals.forEach((v, j) => { const c = eq.getCell(r, j + 1); c.value = v; cell(c, j === 7 || j === 6 ? SELECT : j >= 4 && j <= 5 ? SELECT : INPUT, false, j === 6 ? "0" : j === 7 ? "0" : undefined, j === 3 || j === 5 || j === 9); });
    if (l.category === "PROFINET switch") {
      // quantity = relays of the set / usable ports (Design assumptions B8), rounded up; the relay range stops above the first switch line
      const lastBody = E0 + lines.findIndex((x) => x.category === "PROFINET switch") - 1;
      const rng = (col: string) => `$${col}$${E0}:$${col}$${lastBody}`;
      const c = eq.getCell(r, 8);
      c.value = { formula: `IF('Design assumptions'!$B$5>0,ROUNDUP((SUMIFS(${rng("H")},${rng("A")},$A${r},${rng("E")},"Relay")+ROUNDUP(SUMIFS(${rng("H")},${rng("A")},$A${r},${rng("E")},"Relay")*'Design assumptions'!$B$6/100,0))/'Design assumptions'!$B$5,0),0)`, result: l.qty };
      cell(c, CALC, true, "0");
    }
  });
  [7, 14, 12, 34, 26, 44, 16, 10, 10, 40].forEach((w, i) => { eq.getColumn(i + 1).width = w; });
  const R = (col: string) => `'Equipment schedule'!$${col}$${E0}:$${col}$${E1}`;

  // ---------------- BOQ ----------------
  title(boq, "BOQ: equipment quantities", SUB + " Quantities are SUMIFS over the equipment schedule. Cable items are not included (cable sizing pending).");
  const BH = ["Category", "Specification", "Rating (A; kVA for a transformer)", "Total quantity", "of which standby feeders"];
  BH.forEach((h, i) => { const c = boq.getCell(4, i + 1); c.value = h; cell(c, ORANGE, true); });
  const keyOf = (l: EquipmentLine) => `${l.category}|${l.spec}|${l.rating}`;
  const groups = new Map<string, EquipmentLine>();
  lines.forEach((l) => { if (!groups.has(keyOf(l))) groups.set(keyOf(l), l); });
  const ordered = [...groups.values()].sort((x, y) => CATEGORIES.indexOf(x.category) - CATEGORIES.indexOf(y.category) || x.spec.localeCompare(y.spec) || (Number(x.rating) || 0) - (Number(y.rating) || 0));
  ordered.forEach((g, i) => {
    const r = 5 + i;
    const sel = lines.filter((l) => keyOf(l) === keyOf(g));
    const total = sel.reduce((s, l) => s + l.qty, 0);
    const stand = sel.filter((l) => l.duty === "Standby").reduce((s, l) => s + l.qty, 0);
    boq.getCell(r, 1).value = g.category; boq.getCell(r, 2).value = g.spec; boq.getCell(r, 3).value = g.rating;
    cell(boq.getCell(r, 1), INPUT, false, undefined, true); cell(boq.getCell(r, 2), INPUT, false, undefined, true); cell(boq.getCell(r, 3), INPUT, false, "0");
    const crit = `${R("E")},$A${r},${R("F")},$B${r}` + (g.rating === "" ? "" : `,${R("G")},$C${r}`);
    boq.getCell(r, 4).value = { formula: `SUMIFS(${R("H")},${crit})`, result: total }; cell(boq.getCell(r, 4), CALC, true, "0");
    boq.getCell(r, 5).value = { formula: `SUMIFS(${R("H")},${crit},${R("I")},"Standby")`, result: stand }; cell(boq.getCell(r, 5), CALC, false, "0");
  });
  [34, 52, 18, 14, 18].forEach((w, i) => { boq.getColumn(i + 1).width = w; });

  // ---------------- BOQ matrix: quantities by rating (columns) and set / bus section (rows) ----------------
  title(mx, "BOQ matrix: quantity by rating, transformer set and bus section", SUB + " Cells are SUMIFS over the equipment schedule; standby feeders are included. Blank = 0.");
  type MCol = { group: string; header: string; cats: string[]; spec?: string; rating?: number; perSet?: boolean };
  const uniq = <T,>(a: T[], k: (t: T) => string) => [...new Map(a.map((t) => [k(t), t])).values()];
  const num = (v: number | "") => (typeof v === "number" ? v : 0);
  const BREAKER_ORDER = ["MPCB TM 3P", "MCCB TM 3P", "MCCB LSIG 4P", "EDO ACB LSIG 3P", "EDO ACB LSIG 4P"];
  const breakerCols: MCol[] = uniq(lines.filter((l) => l.category === "Outgoing breaker" || l.category === "Outgoing breaker (PMCC/IMCC feeders)"), (l) => `${l.category}|${l.spec}|${l.rating}`)
    .sort((x, y) => {
      const ix = x.category === "Outgoing breaker" ? (BREAKER_ORDER.indexOf(x.spec) < 0 ? 50 : BREAKER_ORDER.indexOf(x.spec)) : 99;
      const iy = y.category === "Outgoing breaker" ? (BREAKER_ORDER.indexOf(y.spec) < 0 ? 50 : BREAKER_ORDER.indexOf(y.spec)) : 99;
      return ix - iy || num(x.rating) - num(y.rating);
    })
    .map((l) => ({ group: l.category === "Outgoing breaker" ? l.spec : "PMCC/IMCC feeder breakers", header: l.rating === "" ? "?" : `${l.rating} A`, cats: [l.category], spec: l.spec, rating: l.rating === "" ? undefined : l.rating }));
  const ctCols: MCol[] = uniq(lines.filter((l) => l.category === "CT"), (l) => String(l.rating)).sort((x, y) => num(x.rating) - num(y.rating))
    .map((l) => ({ group: `CT primary/${model.basis.ct.meteringSecondaryA}/${model.basis.ct.protectionSecondaryA}, class ${model.basis.ct.meteringClass} / ${model.basis.ct.protectionClass}`, header: `${l.rating} A`, cats: ["CT"], rating: num(l.rating) }));
  const mainCols: MCol[] = [
    ...uniq(lines.filter((l) => l.category === "Transformer"), (l) => String(l.rating)).map((l) => ({ group: "Transformer", header: `${l.rating} kVA`, cats: ["Transformer"], rating: num(l.rating) })),
    ...uniq(lines.filter((l) => l.category === "Incomer ACB"), (l) => String(l.rating)).map((l) => ({ group: "Incomer ACB", header: `${l.rating} A`, cats: ["Incomer ACB"], rating: num(l.rating) })),
    ...uniq(lines.filter((l) => l.category === "Bus coupler ACB"), (l) => String(l.rating)).map((l) => ({ group: "Bus coupler ACB", header: `${l.rating} A`, cats: ["Bus coupler ACB"], rating: num(l.rating) })),
  ];
  const unitCols: MCol[] = [
    ...uniq(lines.filter((l) => l.category === "Relay"), (l) => l.spec).map((l) => ({ group: "Relay", header: l.spec, cats: ["Relay"], spec: l.spec })),
    ...uniq(lines.filter((l) => l.category === "Starter"), (l) => l.spec).map((l) => ({ group: "Starter", header: l.spec, cats: ["Starter"], spec: l.spec })),
    ...(lines.some((l) => l.category === "VFD") ? [{ group: "VFD", header: "VFD", cats: ["VFD"], spec: "VFD" }] : []),
    ...(lines.some((l) => l.category === "PROFINET switch") ? [{ group: "PROFINET switch", header: "PROFINET switch (per set)", cats: ["PROFINET switch"], perSet: true }] : []),
  ];
  const withCouplers = (cols: MCol[]) => cols.some((c) => c.cats[0] === "Bus coupler ACB" || c.cats[0] === "CT");
  let mr = 4;
  const matrix = (heading: string, cols: MCol[], withTotal = true) => {
    if (cols.length === 0) return;
    mx.getCell(mr, 1).value = heading; mx.getCell(mr, 1).font = { name: "Calibri", bold: true, size: 13 };
    mr += 1;
    const top = mr;
    ["Set", "Bus section"].forEach((h, i) => { const c = mx.getCell(top, i + 1); c.value = h; cell(c, ORANGE, true); mx.mergeCells(top, i + 1, top + 1, i + 1); });
    const total = 3 + cols.length;
    if (withTotal) { const tc = mx.getCell(top, total); tc.value = "Total"; cell(tc, ORANGE, true); mx.mergeCells(top, total, top + 1, total); }
    for (let i = 0; i < cols.length;) {
      let j = i; while (j + 1 < cols.length && cols[j + 1].group === cols[i].group) j++;
      const c = mx.getCell(top, 3 + i); c.value = cols[i].group; cell(c, ORANGE, true);
      for (let k = i + 1; k <= j; k++) cell(mx.getCell(top, 3 + k), ORANGE, true);
      if (j > i) mx.mergeCells(top, 3 + i, top, 3 + j);
      i = j + 1;
    }
    cols.forEach((c, i) => { const h = mx.getCell(top + 1, 3 + i); h.value = c.header; cell(h, ORANGE, true); });
    mr = top + 2;
    const L = (n: number) => { let x = ""; for (let v = n; v > 0; v = Math.floor((v - 1) / 26)) x = String.fromCharCode(65 + ((v - 1) % 26)) + x; return x; };
    const fq = (col: MCol, rowRef: number, bySection: boolean) => {
      const base = `${R("A")},$A${rowRef}` + (bySection ? `,${R("B")},$B${rowRef}` : "");
      return col.cats.map((cat) => `SUMIFS(${R("H")},${base},${R("E")},"${cat}"${col.spec ? `,${R("F")},"${col.spec}"` : ""}${col.rating !== undefined ? `,${R("G")},${col.rating}` : ""})`).join("+");
    };
    const qtyOf = (col: MCol, set: number, section?: string) =>
      lines.filter((l) => l.set === set && (section === undefined || l.section === section) && col.cats.includes(l.category) && (!col.spec || l.spec === col.spec) && (col.rating === undefined || l.rating === col.rating)).reduce((n, l) => n + l.qty, 0);
    const grand: number[] = cols.map(() => 0);
    const setTotalRows: number[] = [];
    for (const set of model.sets) {
      const rowsHere = [...set.sections.map((x) => x.name), ...(withCouplers(cols) ? set.couplers : [])];
      const first = mr;
      const setTotals = cols.map(() => 0);
      for (const name of rowsHere) {
        mx.getCell(mr, 1).value = set.index; cell(mx.getCell(mr, 1), INPUT, false, "0");
        mx.getCell(mr, 2).value = name; cell(mx.getCell(mr, 2), INPUT, false, undefined, true);
        let rowSum = 0;
        cols.forEach((c, i) => {
          const q = c.perSet ? 0 : qtyOf(c, set.index, name);
          const cc = mx.getCell(mr, 3 + i);
          if (c.perSet) { cell(cc, CALC, false, "0"); } else { cc.value = { formula: fq(c, mr, true), result: q }; cell(cc, CALC, false, "0;-0;;@"); }
          rowSum += q; setTotals[i] += q;
        });
        if (withTotal) { const rt = mx.getCell(mr, total); rt.value = { formula: `SUM(${L(3)}${mr}:${L(2 + cols.length)}${mr})`, result: rowSum }; cell(rt, CALC, true, "0;-0;;@"); }
        mr++;
      }
      const last = mr - 1;
      mx.getCell(mr, 1).value = `Set ${set.index} total`; cell(mx.getCell(mr, 1), SELECT, true); mx.mergeCells(mr, 1, mr, 2); cell(mx.getCell(mr, 2), SELECT, true);
      let tsum = 0;
      cols.forEach((c, i) => {
        const cc = mx.getCell(mr, 3 + i);
        const q = c.perSet ? qtyOf(c, set.index) : setTotals[i];
        cc.value = { formula: c.perSet ? fq(c, first, false).replace(`$A${first}`, `${L(1)}${first}`) : `SUM(${L(3 + i)}${first}:${L(3 + i)}${last})`, result: q };
        cell(cc, SELECT, true, "0;-0;;@"); tsum += q; grand[i] += q;
      });
      if (withTotal) { const rt = mx.getCell(mr, total); rt.value = { formula: `SUM(${L(3)}${mr}:${L(2 + cols.length)}${mr})`, result: tsum }; cell(rt, SELECT, true, "0;-0;;@"); }
      setTotalRows.push(mr);
      mr++;
    }
    mx.getCell(mr, 1).value = "All sets"; cell(mx.getCell(mr, 1), ORANGE, true); mx.mergeCells(mr, 1, mr, 2); cell(mx.getCell(mr, 2), ORANGE, true);
    let gsum = 0;
    cols.forEach((c, i) => {
      const cc = mx.getCell(mr, 3 + i);
      cc.value = { formula: setTotalRows.map((r) => `${L(3 + i)}${r}`).join("+"), result: grand[i] }; cell(cc, ORANGE, true, "0;-0;;@"); gsum += grand[i];
    });
    if (withTotal) { const rt = mx.getCell(mr, total); rt.value = { formula: `SUM(${L(3)}${mr}:${L(2 + cols.length)}${mr})`, result: gsum }; cell(rt, ORANGE, true, "0;-0;;@"); }
    mr += 3;
  };
  matrix("1. Outgoing feeder breakers (type and rating)", breakerCols);
  matrix("2. Current transformers (primary rating; incomer, bus coupler and outgoing feeders)", ctCols);
  matrix("3. Transformers, incomer ACBs and bus coupler ACBs", mainCols, false);
  matrix("4. Relays, starters, VFDs and PROFINET switches (no total: different items)", unitCols, false);
  mx.getColumn(1).width = 14; mx.getColumn(2).width = 18;
  for (let c = 3; c <= 40; c++) mx.getColumn(c).width = 13;

  // ---------------- Panel schedule ----------------
  title(panel, "Panel schedule: bus section by bus section", SUB);
  const PH = ["Set", "Bus section", "Outgoing feeders (breakers)", "MPCB", "MCCB", "EDO ACB (outgoing)", "PMCC/IMCC feeder breakers", "CTs (outgoing)", "Relays", "Starters", "VFDs", "Standby feeders", "Spare cable runs"];
  PH.forEach((h, i) => { const c = panel.getCell(4, i + 1); c.value = h; cell(c, ORANGE, true); });
  let pr = 5;
  const sections = model.sets.flatMap((s) => s.sections.map((x) => ({ set: s.index, name: x.name })));
  for (const sec of sections) {
    const mine = lines.filter((l) => l.set === sec.set && l.section === sec.name);
    const cnt = (p: (l: EquipmentLine) => boolean) => mine.filter(p).reduce((s, l) => s + l.qty, 0);
    const base = `${R("A")},$A${pr},${R("B")},$B${pr}`;
    const f = (cat: string, extra = "") => `SUMIFS(${R("H")},${base},${R("E")},"${cat}"${extra})`;
    const cols: [string, number, string?][] = [
      [`SUMIFS(${R("H")},${base},${R("E")},"Outgoing breaker")+SUMIFS(${R("H")},${base},${R("E")},"Outgoing breaker (PMCC/IMCC feeders)")`, cnt((l) => l.category === "Outgoing breaker" || l.category === "Outgoing breaker (PMCC/IMCC feeders)")],
      [f("Outgoing breaker", `,${R("F")},"MPCB*"`), cnt((l) => l.category === "Outgoing breaker" && l.spec.startsWith("MPCB"))],
      [f("Outgoing breaker", `,${R("F")},"MCCB*"`), cnt((l) => l.category === "Outgoing breaker" && l.spec.startsWith("MCCB"))],
      [f("Outgoing breaker", `,${R("F")},"EDO ACB*"`), cnt((l) => l.category === "Outgoing breaker" && l.spec.startsWith("EDO ACB"))],
      [f("Outgoing breaker (PMCC/IMCC feeders)"), cnt((l) => l.category === "Outgoing breaker (PMCC/IMCC feeders)")],
      [f("CT"), cnt((l) => l.category === "CT")],
      [f("Relay"), cnt((l) => l.category === "Relay")],
      [f("Starter"), cnt((l) => l.category === "Starter")],
      [f("VFD"), cnt((l) => l.category === "VFD")],
      [`SUMIFS(${R("H")},${base},${R("E")},"Outgoing breaker",${R("I")},"Standby")`, cnt((l) => l.category === "Outgoing breaker" && l.duty === "Standby")],
      [f("Spare cable run"), cnt((l) => l.category === "Spare cable run")],
    ];
    panel.getCell(pr, 1).value = sec.set; cell(panel.getCell(pr, 1), INPUT, false, "0");
    panel.getCell(pr, 2).value = sec.name; cell(panel.getCell(pr, 2), INPUT);
    cols.forEach(([formula, result], i) => { const c = panel.getCell(pr, 3 + i); c.value = { formula, result }; cell(c, CALC, false, "0"); });
    pr++;
  }
  // incomer, couplers and transformers per set
  pr++;
  panel.getCell(pr, 1).value = "Per set: incomers, bus couplers, transformers"; panel.getCell(pr, 1).font = { name: "Calibri", bold: true, size: 12 };
  pr++;
  ["Set", "", "Transformers", "Incomer ACBs", "Bus coupler ACBs", "Incomer / coupler CTs", "PROFINET switches"].forEach((h, i) => { const c = panel.getCell(pr, i + 1); c.value = h; cell(c, ORANGE, true); });
  pr++;
  for (const set of model.sets) {
    const mine = lines.filter((l) => l.set === set.index);
    const n = (cat: string) => mine.filter((l) => l.category === cat).reduce((s, l) => s + l.qty, 0);
    const ctN = mine.filter((l) => l.category === "CT" && (l.feeder.startsWith("Incomer") || l.feeder.startsWith("Bus coupler"))).reduce((s, l) => s + l.qty, 0);
    panel.getCell(pr, 1).value = set.index; cell(panel.getCell(pr, 1), INPUT, false, "0"); cell(panel.getCell(pr, 2), undefined);
    const fs = (cat: string) => `SUMIFS(${R("H")},${R("A")},$A${pr},${R("E")},"${cat}")`;
    const items: [string, number][] = [
      [fs("Transformer"), n("Transformer")], [fs("Incomer ACB"), n("Incomer ACB")], [fs("Bus coupler ACB"), n("Bus coupler ACB")],
      [`SUMIFS(${R("H")},${R("A")},$A${pr},${R("E")},"CT",${R("D")},"Incomer*")+SUMIFS(${R("H")},${R("A")},$A${pr},${R("E")},"CT",${R("D")},"Bus coupler*")`, ctN],
      [fs("PROFINET switch"), n("PROFINET switch")],
    ];
    items.forEach(([formula, result], i) => { const c = panel.getCell(pr, 3 + i); c.value = { formula, result }; cell(c, CALC, false, "0"); });
    pr++;
  }
  [7, 16, 14, 9, 9, 12, 14, 12, 9, 10, 8, 11, 11, 11].forEach((w, i) => { panel.getColumn(i + 1).width = w; });
  panel.getRow(4).height = 48;

  // ---------------- Design assumptions ----------------
  title(das, "Design assumptions (design basis used for this schedule)", "Values as on the Design basis page when the file was made. They are recorded here, not read by formulas. Preliminary design.");
  ["Parameter", "Value", "Note"].forEach((h, i) => { const c = das.getCell(4, i + 1); c.value = h; cell(c, ORANGE, true); });
  const bs = model.basis;
  const sw: [string, number | { formula: string; result: number }, string][] = [
    ["PROFINET switch: ports", bs.profinetSwitch.ports, "Switch size (user: 24 ports, filled fully; no uplink ports)"],
    ["PROFINET switch: spare ports (%)", bs.profinetSwitch.sparePct, "Spare ports = this share of the relays of the set, rounded up (user: 15 %)"],
  ];
  sw.forEach(([k, v, n], i) => {
    const r = 5 + i;
    das.getCell(r, 1).value = k; cell(das.getCell(r, 1), undefined, false, undefined, true);
    das.getCell(r, 2).value = v as ExcelJS.CellValue; cell(das.getCell(r, 2), typeof v === "number" ? INPUT : CALC, false, "0");
    das.getCell(r, 3).value = n; cell(das.getCell(r, 3), undefined, false, undefined, true);
  });
  const rows: [string, string | number, string][] = [
    ["Design voltage for currents (V)", model.secondaryV, "433 V level calculated at this voltage"],
    ["Motor efficiency", a.efficiency, "Design basis 94 %: not manufacturer data"],
    ["Motor power factor", a.pfDol, ""], ["VFD power factor", a.pfVfd, "No efficiency applied; input current to be taken from the manufacturer's data"],
    ["General feeder power factor", a.pfGeneral, ""], ["Design current multiplier", a.designMultiplier, "Not applied to the PMCC/IMCC block feeders"],
    ["Starting multiple, DOL", bs.startingMultiple.DOL, ""], ["Starting multiple, star-delta", bs.startingMultiple["Star-delta"], ""],
    ["Starting multiple, soft starter", bs.startingMultiple["Soft starter"], "To be checked with the vendor"],
    ["Soft starter above (kW)", bs.softStarterAboveKw, "When the load list gives no starter method"],
    ["Thermal-magnetic MCCB for motors from (kW)", bs.thermalMagneticMccbFromKw, "Below this an MPCB"],
    ["Largest MPCB rating (A)", bs.mpcbMaxA ?? "No limit", "A larger breaker below the kW limit becomes a thermal-magnetic MCCB"],
    ["Poles, motor feeder / other feeder", `${bs.motorPoles}P / ${bs.feederPoles}P`, ""],
    ["630 A as MCCB", a.mccb630 ? "Yes" : "No", "No: 400 to 630 A is a 630 A EDO ACB"],
    ["CT", `primary/${bs.ct.meteringSecondaryA}/${bs.ct.protectionSecondaryA} A, metering class ${bs.ct.meteringClass}, protection class ${bs.ct.protectionClass}`, ""],
    ["Spare cable runs per outgoing", bs.spareRuns, "Provision, no cable connected"],
    ["Incomer / bus coupler ACB (A)", model.incomerAcbA ?? "to be provided", `Rule by transformer rating: ${Object.entries(bs.incomerAcbByKva).map(([k, v]) => `${k} kVA: ${v} A`).join(", ")}`],
    ["LSIG settings, Icu, Ics", "Not populated", "Pending fault level data"],
    ["Cable data", "To be provided", "Ampacity, derating, voltage drop limits, lengths: not supplied, cable sizing not done"],
  ];
  rows.forEach(([k, v, n], i) => {
    const r = 8 + i;
    das.getCell(r, 1).value = k; cell(das.getCell(r, 1), undefined, false, undefined, true);
    das.getCell(r, 2).value = v; cell(das.getCell(r, 2), INPUT, false, typeof v === "number" ? "0.00" : undefined);
    das.getCell(r, 3).value = n; cell(das.getCell(r, 3), undefined, false, undefined, true);
  });
  das.getColumn(1).width = 44; das.getColumn(2).width = 40; das.getColumn(3).width = 80;

  // ---------------- Notes ----------------
  const nl: [string, string][] = [
    ["Status", "PRELIMINARY design. Not verified and not approved for construction."],
    ["Scope", "Transformers, incomer and bus coupler ACBs, outgoing breakers, CTs, relays, starters, VFDs and spare-run provisions of the SLD. Cables, glands and terminations are not included: cable sizing is pending."],
    ["Counting", "One breaker, one CT (primary/1/1 with metering and protection classes) and one relay per outgoing feeder; one contactor, star-delta or soft starter per non-VFD motor; one VFD per VFD feeder. Standby feeders are real equipment and are included (shown in the standby column)."],
    ["PMCC/IMCC feeders", "Counted as listed in the load list, one outgoing breaker each; their breaker type, CT and relay are not defined in the app."],
    ["VFD", "VFD sizes are taken from the manufacturer's data; the schedule only counts them."],
    ["PROFINET switches", "Every relay is on PROFINET. Switches per transformer set = (relays of the set + spare ports, 15 % of the relays rounded up) / ports, rounded up. Example: 60 relays + 9 spare = 69 ports, so 3 switches of 24 (24 + 24 + 12 relays). The parameters are on the Design assumptions sheet and the quantity recalculates. Cabling, the PLC and switch accessories are not counted."],
    ["Quantities", "The BOQ is a count from the SLD, not a procurement quantity: no spares, wastage or project allowances are added."],
  ];
  notes.getCell("A1").value = "Notes"; notes.getCell("A1").font = { name: "Calibri", bold: true, size: 14 };
  nl.forEach(([k, v], i) => {
    const a1 = notes.getCell(3 + i, 1); a1.value = k; cell(a1, ORANGE, true);
    const b1 = notes.getCell(3 + i, 2); b1.value = v; cell(b1, undefined, false, undefined, true);
    notes.getRow(3 + i).height = 48;
  });
  notes.getColumn(1).width = 20; notes.getColumn(2).width = 120;
  return wb;
}

export async function equipmentWorkbookBuffer(model: SldModel, a?: MccAssumptions, o?: { sourceName?: string }): Promise<ArrayBuffer> {
  const wb = buildEquipmentWorkbook(model, a, o);
  const clean = stripAuthor(new Uint8Array(await wb.xlsx.writeBuffer()));
  return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
}
