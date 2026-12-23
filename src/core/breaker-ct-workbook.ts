/**
 * Breaker and CT schedule workbook (real .xlsx, working formulas): every feeder of the SLD, transformer set by set,
 * with current, design current, breaker device, release, poles, rating, CT primary/1/1 with classes, relay and starting current.
 * All project values are on the Assumptions sheet and are read by the formulas (no hidden logic). Rules: docs/sld.md.
 * Preliminary design: not verified, not approved for construction.
 */
import ExcelJS from "exceljs";
import { ACB_RATINGS_A, CT_PRIMARIES_A, MCCB_RATINGS_A, DEFAULT_MCC_ASSUMPTIONS, ACB_THRESHOLD_A, type MccAssumptions } from "./mcc-breaker";
import { stripAuthor } from "./mcc-workbook";
import { RELAY, RELAY_USE_FEEDER, RELAY_USE_MOTOR } from "./protection";
import type { SldFeeder, SldModel } from "./sld";

const INPUT = "FFDDEBF7"; // editable input
const CALC = "FFE2EFDA"; // calculated
const SELECT = "FFFFF2CC"; // preliminary selection
const ORANGE = "FFFFE0B2"; // headers
const THIN = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const CENTER = { vertical: "middle" as const, horizontal: "center" as const, wrapText: true };

const letter = (n: number) => {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

/** ACB ladder used in the selection: 800 A is built as 1000 A (same as the application). */
const ACB_LADDER = ACB_RATINGS_A.filter((r) => r !== 800);

export interface BreakerCtOptions {
  sourceName?: string;
  /** Standby feeders are listed (marked Standby); the schedule does not depend on the standby switch. */
}

/** Assumption rows: key, label, value, note, number format. Addresses are Assumptions!$B$<row>. */
function assumptionRows(model: SldModel, a: MccAssumptions) {
  return [
    ["voltage", "Design voltage for currents (V)", model.secondaryV, "415 V design voltage for the 433 V level (design basis).", "0"],
    ["eta", "Motor efficiency (DOL, star-delta, soft starter)", a.efficiency, "Design basis 94 %: not manufacturer data.", "0.00"],
    ["pfMotor", "Motor power factor (DOL, star-delta, soft starter)", a.pfDol, "Design basis 0.85.", "0.00"],
    ["pfVfd", "VFD power factor (no efficiency applied)", a.pfVfd, "0.9 kept (user). VFD input current to be taken from the manufacturer's data.", "0.00"],
    ["pfFeeder", "General feeder power factor", a.pfGeneral, "Applies to feeders given in kW only.", "0.00"],
    ["mult", "Design current multiplier", a.designMultiplier, "Design current = current x multiplier (not applied to PMCC/IMCC block feeders).", "0.00"],
    ["mccbMax", "Largest MCCB (A)", ACB_THRESHOLD_A, "Above this an EDO ACB (630 A up to 630 A, then the ACB ladder).", "0"],
    ["mccb630", "Take 630 A as MCCB (1 = yes, 0 = no)", a.mccb630 ? 1 : 0, "0: 400 to 630 A is a 630 A EDO ACB.", "0"],
    ["tmKw", "Thermal-magnetic MCCB for motors from (kW)", model.basis.thermalMagneticMccbFromKw, "Below this a motor feeder has an MPCB.", "0"],
    ["mpcbMax", "Largest MPCB rating (A; 0 = no limit)", model.basis.mpcbMaxA ?? 0, "A motor below the kW limit whose breaker is larger gets a thermal-magnetic MCCB. 0: no limit given yet.", "0"],
    ["motorPoles", "Poles, motor feeder (MPCB / MCCB)", model.basis.motorPoles, "A motor ACB is 4P (feeder poles).", "0"],
    ["feederPoles", "Poles, other outgoing feeder and every ACB", model.basis.feederPoles, "", "0"],
    ["startDol", "Starting current / full-load current, DOL", model.basis.startingMultiple.DOL, "", "0.00"],
    ["startSd", "Starting current / full-load current, star-delta", model.basis.startingMultiple["Star-delta"], "", "0.00"],
    ["startSs", "Starting current / full-load current, soft starter", model.basis.startingMultiple["Soft starter"], "User's choice: to be checked with the vendor.", "0.00"],
    ["ctMeter", "CT metering secondary (A)", model.basis.ct.meteringSecondaryA, "", "0"],
    ["ctProt", "CT protection secondary (A)", model.basis.ct.protectionSecondaryA, "", "0"],
    ["ctMeterClass", "CT metering class", model.basis.ct.meteringClass, "", "@"],
    ["ctProtClass", "CT protection class", model.basis.ct.protectionClass, "", "@"],
    ["ctMin", "Smallest breaker rating with a CT in the list (A)", 100, "The CT primary list starts at 100 A: smaller feeders show 'to be defined'.", "0"],
    ["incomer", "Incomer ACB (A)", model.incomerAcbA ?? "", "By transformer rating (2000 kVA 3200 A, 2500 kVA 3600 A); blank = to be provided.", "0"],
    ["coupler", "Bus coupler ACB (A)", model.couplerAcbA ?? "", "Same rule as the incomer.", "0"],
  ] as const;
}

type Key = ReturnType<typeof assumptionRows>[number][0];

export function buildBreakerCtWorkbook(model: SldModel, a: MccAssumptions = DEFAULT_MCC_ASSUMPTIONS, o: BreakerCtOptions = {}): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = ""; wb.lastModifiedBy = "";
  wb.calcProperties.fullCalcOnLoad = true;
  const ws = wb.addWorksheet("Breaker & CT schedule", { views: [{ state: "frozen", ySplit: 5, xSplit: 4, showGridLines: false }] });
  const as = wb.addWorksheet("Assumptions", { views: [{ showGridLines: false }] });
  const notes = wb.addWorksheet("Notes", { views: [{ showGridLines: false }] });

  const cell = (c: ExcelJS.Cell, fill: string | undefined, bold = false, format?: string) => {
    if (fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    c.border = BORDER; c.alignment = CENTER; c.font = { name: "Calibri", size: 11, bold };
    if (format) c.numFmt = format;
  };

  // ---------------- Assumptions ----------------
  const rows = assumptionRows(model, a);
  as.getCell("A1").value = "Assumptions (design basis): the schedule reads these cells"; as.getCell("A1").font = { name: "Calibri", bold: true, size: 14 };
  as.getCell("A2").value = "Blue = editable input. Change a value and the schedule recalculates. Preliminary design: not verified, not approved for construction.";
  as.getCell("A2").font = { name: "Calibri", italic: true, size: 11 };
  ["Parameter", "Value", "Note"].forEach((h, i) => { const c = as.getCell(3, i + 1); c.value = h; cell(c, ORANGE, true); });
  const addr: Record<string, string> = {};
  rows.forEach(([key, label, value, note, fmt], i) => {
    const r = 4 + i;
    as.getCell(r, 1).value = label; cell(as.getCell(r, 1), undefined);
    as.getCell(r, 2).value = value as ExcelJS.CellValue; cell(as.getCell(r, 2), INPUT, false, fmt);
    as.getCell(r, 3).value = note; cell(as.getCell(r, 3), undefined);
    addr[key] = `Assumptions!$B$${r}`;
  });
  const A = (k: Key) => addr[k];
  // ladders
  const lad = (col: number, title: string, values: readonly number[]) => {
    const h = as.getCell(3, col); h.value = title; cell(h, ORANGE, true);
    values.forEach((v, i) => { const c = as.getCell(4 + i, col); c.value = v; cell(c, INPUT, false, "0"); });
    return `Assumptions!$${letter(col)}$4:$${letter(col)}$${3 + values.length}`;
  };
  const MCCB = lad(5, "MCCB ratings (A)", MCCB_RATINGS_A);
  const ACB = lad(6, "EDO ACB ratings (A)", ACB_LADDER);
  const CT = lad(7, "CT primaries (A)", CT_PRIMARIES_A);
  as.getColumn(1).width = 52; as.getColumn(2).width = 14; as.getColumn(3).width = 80;
  [5, 6, 7].forEach((c) => { as.getColumn(c).width = 16; });

  // ---------------- Schedule ----------------
  ws.getCell("A1").value = `Breaker and CT schedule: ${model.transformers} x ${model.ratingKva} kVA, ${model.voltageV} V level (currents at ${model.secondaryV} V)`;
  ws.getCell("A1").font = { name: "Calibri", bold: true, size: 16 };
  ws.getCell("A2").value = `Source: ${o.sourceName || "load list"}. PRELIMINARY design (not verified, not approved for construction). Blue = input, green = calculated, yellow = preliminary selection. LSIG settings, Icu and Ics are pending fault data.`;
  ws.getCell("A2").font = { name: "Calibri", italic: true, size: 11 };

  type Col = { key: string; header: string; kind: "input" | "calc" | "select"; width: number; format?: string };
  const COLS: Col[] = [
    { key: "set", header: "Set", kind: "input", width: 7 },
    { key: "section", header: "Bus section", kind: "input", width: 10 },
    { key: "tag", header: "Tag", kind: "input", width: 12 },
    { key: "desc", header: "Feeder", kind: "input", width: 34 },
    { key: "type", header: "Type", kind: "input", width: 10 },
    { key: "starter", header: "Starter method", kind: "input", width: 13 },
    { key: "duty", header: "Duty", kind: "input", width: 10 },
    { key: "kw", header: "Motor / load (kW)", kind: "input", width: 11, format: "0.00" },
    { key: "amps", header: "Entered current (A)", kind: "input", width: 11, format: "0.00" },
    { key: "cur", header: "Current (A)", kind: "calc", width: 11, format: "0.00" },
    { key: "design", header: "Design current (A)", kind: "calc", width: 11, format: "0.00" },
    { key: "kind", header: "Breaker type", kind: "select", width: 11 },
    { key: "rating", header: "Breaker rating (A)", kind: "select", width: 11, format: "0" },
    { key: "device", header: "Device", kind: "select", width: 11 },
    { key: "release", header: "Release / protection", kind: "select", width: 17 },
    { key: "poles", header: "Poles", kind: "select", width: 7, format: "0" },
    { key: "ctp", header: "CT primary (A)", kind: "select", width: 13 },
    { key: "ctr", header: "CT ratio (primary/metering/protection, A)", kind: "select", width: 15 },
    { key: "ctm", header: "Metering CT class", kind: "select", width: 10 },
    { key: "ctpc", header: "Protection CT class", kind: "select", width: 11 },
    { key: "relay", header: "Relay", kind: "select", width: 26 },
    { key: "mult", header: "Starting current multiple", kind: "calc", width: 11, format: "0.00" },
    { key: "start", header: "Starting current (A)", kind: "calc", width: 11, format: "0.00" },
    { key: "status", header: "Design status", kind: "input", width: 13 },
    { key: "note", header: "Note", kind: "input", width: 40 },
  ];
  const L: Record<string, string> = {};
  COLS.forEach((c, i) => { L[c.key] = letter(i + 1); });
  const HEAD = 5;
  COLS.forEach((c, i) => {
    const h = ws.getCell(HEAD, i + 1);
    h.value = c.header; cell(h, ORANGE, true);
    ws.getColumn(i + 1).width = c.width;
  });
  ws.getRow(HEAD).height = 48;

  let r = HEAD;
  const put = (key: string, value: ExcelJS.CellValue | { formula: string; result?: ExcelJS.CellValue }, kindOverride?: "input" | "calc" | "select") => {
    const col = COLS.find((c) => c.key === key)!;
    const c = ws.getCell(r, COLS.indexOf(col) + 1);
    c.value = (value === undefined || value === "" ? null : value) as ExcelJS.CellValue;
    cell(c, { input: INPUT, calc: CALC, select: SELECT }[kindOverride ?? col.kind], false, col.format);
  };
  const f = (key: string) => `${L[key]}${r}`;

  const feederRow = (setIndex: number, section: string, x: SldFeeder) => {
    r += 1;
    const block = x.type === "BLOCK";
    const motor = x.type === "DOL";
    const cur = x.currentA > 0 ? x.currentA : "";
    const des = x.designA > 0 ? x.designA : "";
    const ratingNum = x.breaker.kind !== "REVIEW" ? x.breaker.ratingA : undefined;
    const reviewRes = typeof des === "number" ? "REVIEW" : "";
    const p = x.protection;
    put("set", setIndex); put("section", section); put("tag", x.tag ?? ""); put("desc", x.description + (x.standby ? " (standby)" : ""));
    put("type", block ? "BLOCK" : x.type); put("starter", x.starter ?? ""); put("duty", x.standby ? "Standby" : "Working");
    put("kw", x.ratedKw ?? ""); put("amps", x.ratedAmps ?? "");
    // current: entered wins, else kW with the pf (and efficiency for motors)
    const pfExpr = `IF(${f("type")}="VFD",${A("pfVfd")},IF(${f("type")}="FEEDER",${A("pfFeeder")},${A("pfMotor")}*${A("eta")}))`;
    put("cur", { formula: `IF(ISNUMBER(${f("amps")}),${f("amps")},IF(ISNUMBER(${f("kw")}),${f("kw")}*1000/(SQRT(3)*${A("voltage")}*${pfExpr}),""))`, result: cur });
    put("design", { formula: `IF(${f("cur")}="","",${f("cur")}*IF(${f("type")}="BLOCK",1,${A("mult")}))`, result: des });
    put("kind", { formula: `IF(${f("design")}="","",IF(${f("design")}>4000,"REVIEW",IF(OR(${f("design")}<=${A("mccbMax")},AND(${A("mccb630")}=1,${f("design")}<=630)),"MCCB","EDO ACB")))`, result: x.breaker.kind === "REVIEW" ? reviewRes : typeof des === "number" ? x.breaker.kind : "" });
    put("rating", { formula: `IF(${f("kind")}="","",IF(${f("kind")}="REVIEW","REVIEW",IF(${f("design")}<=${A("mccbMax")},INDEX(${MCCB},COUNTIF(${MCCB},"<"&${f("design")})+1),IF(${f("design")}<=630,630,INDEX(${ACB},COUNTIF(${ACB},"<"&${f("design")})+1)))))`, result: ratingNum ?? reviewRes });
    const dev = x.breaker.kind === "REVIEW" ? reviewRes : typeof des !== "number" ? "" : block ? (x.breaker.kind === "EDO ACB" ? "EDO ACB" : "MCCB") : p.device;
    put("device", { formula: `IF(${f("kind")}="","",IF(${f("kind")}="REVIEW","REVIEW",IF(${f("kind")}="EDO ACB","EDO ACB",IF(${f("type")}="DOL",IF(ISNUMBER(${f("kw")}),IF(OR(${f("kw")}>=${A("tmKw")},AND(${A("mpcbMax")}>0,N(${f("rating")})>${A("mpcbMax")})),"MCCB","MPCB"),"MCCB"),"MCCB"))))`, result: dev });
    const rel = block || typeof des !== "number" || x.breaker.kind === "REVIEW" ? "" : p.release;
    put("release", { formula: `IF(OR(${f("kind")}="",${f("kind")}="REVIEW",${f("type")}="BLOCK"),"",IF(OR(${f("kind")}="EDO ACB",${f("type")}<>"DOL"),"Electronic LSIG","Thermal-magnetic"))`, result: rel });
    put("poles", { formula: `IF(${f("release")}="","",IF(AND(${f("type")}="DOL",${f("device")}<>"EDO ACB"),${A("motorPoles")},${A("feederPoles")}))`, result: rel ? p.poles : "" });
    const ctp = block || typeof ratingNum !== "number" ? "" : p.ctPrimaryA ?? "to be defined";
    put("ctp", { formula: `IF(OR(${f("type")}="BLOCK",NOT(ISNUMBER(${f("rating")}))),"",IF(${f("rating")}<${A("ctMin")},"to be defined",INDEX(${CT},COUNTIF(${CT},"<"&${f("rating")})+1)))`, result: ctp });
    put("ctr", { formula: `IF(ISNUMBER(${f("ctp")}),${f("ctp")}&"/"&${A("ctMeter")}&"/"&${A("ctProt")},${f("ctp")})`, result: typeof ctp === "number" ? p.ctRatio : ctp });
    put("ctm", { formula: `IF(ISNUMBER(${f("ctp")}),${A("ctMeterClass")},"")`, result: typeof ctp === "number" ? model.basis.ct.meteringClass : "" });
    put("ctpc", { formula: `IF(ISNUMBER(${f("ctp")}),${A("ctProtClass")},"")`, result: typeof ctp === "number" ? model.basis.ct.protectionClass : "" });
    put("relay", { formula: `IF(${f("type")}="BLOCK","",IF(${f("type")}="DOL","${RELAY}: ${RELAY_USE_MOTOR}","${RELAY}: ${RELAY_USE_FEEDER}"))`, result: block ? "" : `${RELAY}: ${motor ? RELAY_USE_MOTOR : RELAY_USE_FEEDER}` });
    const mult = x.starting ? x.starting.multiple : "";
    put("mult", { formula: `IF(${f("type")}<>"DOL","",IF(${f("starter")}="Star-delta",${A("startSd")},IF(${f("starter")}="Soft starter",${A("startSs")},${A("startDol")})))`, result: mult });
    put("start", { formula: `IF(OR(${f("mult")}="",${f("cur")}=""),"",${f("cur")}*${f("mult")})`, result: x.starting ? x.starting.a : "" });
    put("status", "Preliminary");
    put("note", [x.note, p.note, x.standby && x.replaces ? `Standby: replaces ${x.replaces}` : "", x.replacedBy ? `Replaced by standby ${x.replacedBy}` : ""].filter(Boolean).join("; "));
  };

  const busRow = (setIndex: number, section: string, name: string, kind: "incomer" | "coupler", rating: number | undefined, ctA: number | undefined) => {
    r += 1;
    const key = kind === "incomer" ? "incomer" : "coupler";
    put("set", setIndex); put("section", section); put("tag", ""); put("desc", name); put("type", kind === "incomer" ? "INCOMER" : "COUPLER");
    put("starter", ""); put("duty", "Working"); put("kw", ""); put("amps", ""); put("cur", ""); put("design", ""); put("mult", ""); put("start", "");
    const given = rating !== undefined;
    put("kind", { formula: `IF(ISNUMBER(${A(key)}),"EDO ACB","")`, result: given ? "EDO ACB" : "" });
    put("rating", { formula: `IF(ISNUMBER(${A(key)}),${A(key)},"to be provided")`, result: rating ?? "to be provided" });
    put("device", { formula: `IF(${f("kind")}="","","EDO ACB")`, result: given ? "EDO ACB" : "" });
    put("release", { formula: `IF(${f("kind")}="","","Electronic LSIG")`, result: given ? "Electronic LSIG" : "" });
    put("poles", { formula: `IF(${f("kind")}="","",${A("feederPoles")})`, result: given ? model.basis.feederPoles : "" });
    put("ctp", { formula: `IF(ISNUMBER(${f("rating")}),INDEX(${CT},COUNTIF(${CT},"<"&${f("rating")})+1),"to be provided")`, result: ctA ?? "to be provided" });
    put("ctr", { formula: `IF(ISNUMBER(${f("ctp")}),${f("ctp")}&"/"&${A("ctMeter")}&"/"&${A("ctProt")},${f("ctp")})`, result: ctA ? `${ctA}/${model.basis.ct.meteringSecondaryA}/${model.basis.ct.protectionSecondaryA}` : "to be provided" });
    put("ctm", { formula: `IF(ISNUMBER(${f("ctp")}),${A("ctMeterClass")},"")`, result: ctA ? model.basis.ct.meteringClass : "" });
    put("ctpc", { formula: `IF(ISNUMBER(${f("ctp")}),${A("ctProtClass")},"")`, result: ctA ? model.basis.ct.protectionClass : "" });
    put("relay", `${RELAY}: ${RELAY_USE_FEEDER}`);
    put("status", "Preliminary");
    put("note", kind === "incomer" ? `Rated current of the transformer ${Math.round(model.ratedCurrentA)} A` : "Normally open");
  };

  for (const set of model.sets) {
    set.sections.forEach((sec, i) => {
      busRow(set.index, sec.name, `${sec.name} incomer ACB`, "incomer", model.incomerAcbA, model.incomerCtA);
      sec.feeders.forEach((x) => feederRow(set.index, sec.name, x));
      if (i < set.sections.length - 1) busRow(set.index, sec.name, set.couplers[i] ?? `BC${i + 1}`, "coupler", model.couplerAcbA, model.couplerCtA);
    });
  }
  ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: r, column: COLS.length } };

  // ---------------- Notes ----------------
  const lines: [string, string][] = [
    ["Status", "PRELIMINARY design. Not verified and not approved for construction. Final breaker and CT data come from manufacturer datasheets."],
    ["Current", "Entered current wins; else kW x 1000 / (sqrt(3) x V x pf [x efficiency for DOL, star-delta and soft-starter motors]). VFD: pf 0.9, no efficiency; VFD input current to be checked with the manufacturer."],
    ["Design current", "Current x the multiplier on the Assumptions sheet (1.25). PMCC/IMCC block feeders are taken at their stated current."],
    ["Breaker", "Design current up to the largest MCCB: next MCCB rating. Above it: 630 A EDO ACB up to 630 A, then the next standard ACB; above 4000 A: REVIEW."],
    ["Device and release", "Motors (DOL, star-delta, soft starter): MPCB below 100 kW, thermal-magnetic MCCB from 100 kW (3P); an ACB (any size, motors included) has electronic LSIG and is 4P. VFD input and other feeders: MCCB with electronic LSIG, 4P."],
    ["CT", "Primary = smallest standard primary not below the breaker rating (list on the Assumptions sheet); secondaries 1 A metering and 1 A protection; metering class 0.5, protection class 5P20. The list starts at 100 A; there is no 3600 A primary (4000 A is used)."],
    ["Relay", "Every feeder has the same device, a motor protection relay on PROFINET (connected through the PROFINET switch to the PLC). On motors its protection and current output are used; on VFD feeders and other feeders it only measures current and sends it to the PLC."],
    ["Starting current", "Full-load current x the multiple (DOL 6, star-delta 2.5, soft starter 1.5). Informative: no starting voltage drop is calculated."],
    ["Pending", "LSIG settings, Icu, Ics (fault data), cable sizes and runs (cable data), short-circuit withstand, discrimination."],
    ["Number format", "Calculations are shown to two decimal places by number format; the values are not rounded."],
  ];
  notes.getCell("A1").value = "Notes"; notes.getCell("A1").font = { name: "Calibri", bold: true, size: 14 };
  lines.forEach(([k, v], i) => {
    const a1 = notes.getCell(3 + i, 1); a1.value = k; cell(a1, ORANGE, true);
    const b1 = notes.getCell(3 + i, 2); b1.value = v; cell(b1, undefined);
    b1.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    notes.getRow(3 + i).height = 48;
  });
  notes.getColumn(1).width = 22; notes.getColumn(2).width = 120;
  return wb;
}

export async function breakerCtWorkbookBuffer(model: SldModel, a?: MccAssumptions, o?: BreakerCtOptions): Promise<ArrayBuffer> {
  const wb = buildBreakerCtWorkbook(model, a, o);
  const clean = stripAuthor(new Uint8Array(await wb.xlsx.writeBuffer()));
  return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
}
