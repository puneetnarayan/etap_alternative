/**
 * Motor and feeder schedule with load summary (real .xlsx, working formulas), from the SLD model, set by set.
 * Per feeder: current, design current, kVA, kW, kvar, demand and starting current; per bus section and set: connected and demand
 * load, loading of the transformer, standby listed apart (not counted). Project values are on the Assumptions sheet.
 * Preliminary design: not verified, not approved for construction. Rules: docs/sld.md.
 */
import ExcelJS from "exceljs";
import { DEFAULT_MCC_ASSUMPTIONS, type MccAssumptions } from "./mcc-breaker";
import { DESIGN_BASIS } from "./design-basis";
import { stripAuthor } from "./mcc-workbook";
import type { SldModel } from "./sld";

const INPUT = "FFDDEBF7";
const CALC = "FFE2EFDA";
const ORANGE = "FFFFE0B2";
const THIN = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const CENTER = { vertical: "middle" as const, horizontal: "center" as const, wrapText: true };
const SQ3 = Math.sqrt(3);

const letter = (n: number) => {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

const SHEET = "Motor & feeder schedule";

export function buildLoadScheduleWorkbook(model: SldModel, a: MccAssumptions = DEFAULT_MCC_ASSUMPTIONS, o: { sourceName?: string } = {}): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = ""; wb.lastModifiedBy = "";
  wb.calcProperties.fullCalcOnLoad = true;
  const ws = wb.addWorksheet(SHEET, { views: [{ state: "frozen", ySplit: 5, xSplit: 4, showGridLines: false }] });
  const sum = wb.addWorksheet("Load summary", { views: [{ showGridLines: false }] });
  const as = wb.addWorksheet("Assumptions", { views: [{ showGridLines: false }] });
  const notes = wb.addWorksheet("Notes", { views: [{ showGridLines: false }] });

  const cell = (c: ExcelJS.Cell, fill: string | undefined, bold = false, format?: string) => {
    if (fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    c.border = BORDER; c.alignment = CENTER; c.font = { name: "Calibri", size: 11, bold };
    if (format) c.numFmt = format;
  };

  // ---------------- Assumptions ----------------
  const arows: [string, string, number, string, string][] = [
    ["voltage", "Design voltage for currents (V)", model.secondaryV, "415 V design voltage for the 433 V level.", "0"],
    ["eta", "Motor efficiency (DOL, star-delta, soft starter)", a.efficiency, "Design basis 94 %: not manufacturer data.", "0.00"],
    ["pfMotor", "Motor power factor (DOL, star-delta, soft starter)", a.pfDol, "Design basis 0.85.", "0.00"],
    ["pfVfd", "VFD power factor (no efficiency applied)", a.pfVfd, "VFD input current to be taken from the manufacturer's data.", "0.00"],
    ["pfFeeder", "General feeder and PMCC/IMCC block power factor", a.pfGeneral, "Assumed 0.7 for feeders given in kW or amps only.", "0.00"],
    ["mult", "Design current multiplier", a.designMultiplier, "Not applied to PMCC/IMCC block feeders.", "0.00"],
    ["startDol", "Starting current / full-load current, DOL", DESIGN_BASIS.startingMultiple.DOL, "", "0.00"],
    ["startSd", "Starting current / full-load current, star-delta", DESIGN_BASIS.startingMultiple["Star-delta"], "", "0.00"],
    ["startSs", "Starting current / full-load current, soft starter", DESIGN_BASIS.startingMultiple["Soft starter"], "User's choice: to be checked with the vendor.", "0.00"],
    ["rating", "Transformer rating (kVA)", model.ratingKva, "From the Transformer sizing.", "#,##0"],
    ["limit", "Normal loading limit of a bus section", model.normalLimit, "From the Transformer sizing (fraction of the rating).", "0.00"],
  ];
  as.getCell("A1").value = "Assumptions (design basis): the schedule and the summary read these cells"; as.getCell("A1").font = { name: "Calibri", bold: true, size: 14 };
  as.getCell("A2").value = "Blue = editable input. Preliminary design: not verified, not approved for construction."; as.getCell("A2").font = { name: "Calibri", italic: true };
  ["Parameter", "Value", "Note"].forEach((h, i) => { const c = as.getCell(3, i + 1); c.value = h; cell(c, ORANGE, true); });
  const addr: Record<string, string> = {};
  arows.forEach(([key, label, value, note, fmt], i) => {
    const r = 4 + i;
    as.getCell(r, 1).value = label; cell(as.getCell(r, 1), undefined);
    as.getCell(r, 2).value = value; cell(as.getCell(r, 2), INPUT, false, fmt);
    as.getCell(r, 3).value = note; cell(as.getCell(r, 3), undefined);
    addr[key] = `Assumptions!$B$${r}`;
  });
  as.getColumn(1).width = 52; as.getColumn(2).width = 14; as.getColumn(3).width = 70;
  const A = (k: string) => addr[k];

  // ---------------- Schedule ----------------
  ws.getCell("A1").value = `Motor and feeder schedule: ${model.transformers} x ${model.ratingKva} kVA, ${model.voltageV} V level (currents at ${model.secondaryV} V)`;
  ws.getCell("A1").font = { name: "Calibri", bold: true, size: 16 };
  ws.getCell("A2").value = `Source: ${o.sourceName || "load list"}. PRELIMINARY design (not verified, not approved for construction). Blue = input, green = calculated. Standby feeders are listed and are not counted in the load summary.`;
  ws.getCell("A2").font = { name: "Calibri", italic: true, size: 11 };

  type Col = { key: string; header: string; kind: "input" | "calc"; width: number; format?: string };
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
    { key: "qty", header: "Quantity counted", kind: "input", width: 10, format: "0" },
    { key: "df", header: "Demand factor", kind: "input", width: 10, format: "0.00" },
    { key: "eta", header: "Efficiency used", kind: "calc", width: 10, format: "0.00" },
    { key: "pf", header: "Power factor used", kind: "calc", width: 10, format: "0.00" },
    { key: "cur", header: "Current each (A)", kind: "calc", width: 11, format: "0.00" },
    { key: "design", header: "Design current each (A)", kind: "calc", width: 12, format: "0.00" },
    { key: "kvaEach", header: "kVA each", kind: "calc", width: 11, format: "0.00" },
    { key: "kva", header: "kVA total", kind: "calc", width: 11, format: "0.00" },
    { key: "kwT", header: "kW total", kind: "calc", width: 11, format: "0.00" },
    { key: "kvarT", header: "kvar total", kind: "calc", width: 11, format: "0.00" },
    { key: "dkw", header: "Demand kW", kind: "calc", width: 11, format: "0.00" },
    { key: "dkvar", header: "Demand kvar", kind: "calc", width: 11, format: "0.00" },
    { key: "mult", header: "Starting current multiple", kind: "calc", width: 11, format: "0.00" },
    { key: "start", header: "Starting current (A)", kind: "calc", width: 11, format: "0.00" },
    { key: "sizing", header: "kVA in the transformer sizing (433 V basis, reference)", kind: "input", width: 16, format: "0.00" },
    { key: "status", header: "Design status", kind: "input", width: 13 },
    { key: "note", header: "Note", kind: "input", width: 36 },
  ];
  const L: Record<string, string> = {};
  COLS.forEach((c, i) => { L[c.key] = letter(i + 1); });
  const HEAD = 5;
  COLS.forEach((c, i) => { const h = ws.getCell(HEAD, i + 1); h.value = c.header; cell(h, ORANGE, true); ws.getColumn(i + 1).width = c.width; });
  ws.getRow(HEAD).height = 62;

  let r = HEAD;
  const put = (key: string, value: ExcelJS.CellValue | { formula: string; result?: ExcelJS.CellValue }) => {
    const col = COLS.find((c) => c.key === key)!;
    const c = ws.getCell(r, COLS.indexOf(col) + 1);
    c.value = (value === undefined || value === "" ? null : value) as ExcelJS.CellValue;
    cell(c, col.kind === "input" ? INPUT : CALC, false, col.format);
  };
  const f = (key: string) => `${L[key]}${r}`;

  for (const set of model.sets) {
    for (const sec of set.sections) {
      for (const x of sec.feeders) {
        r += 1;
        const block = x.type === "BLOCK";
        const qty = x.qty ?? 1;
        const pf = x.type === "DOL" ? a.pfDol : x.type === "VFD" ? a.pfVfd : a.pfGeneral;
        const eta = x.type === "DOL" ? a.efficiency : "";
        const cur = x.currentA > 0 ? x.currentA : "";
        const kvaEach = typeof cur === "number" ? (SQ3 * model.secondaryV * cur) / 1000 : "";
        const kva = typeof kvaEach === "number" ? kvaEach * qty : "";
        const kwT = typeof kva === "number" ? kva * pf : "";
        const kvarT = typeof kva === "number" && typeof kwT === "number" ? Math.sqrt(Math.max(0, kva * kva - kwT * kwT)) : "";
        put("set", set.index); put("section", sec.name); put("tag", x.tag ?? ""); put("desc", x.description + (x.standby ? " (standby)" : ""));
        put("type", block ? "BLOCK" : x.type); put("starter", x.starter ?? ""); put("duty", x.standby ? "Standby" : "Working");
        put("kw", x.ratedKw ?? ""); put("amps", x.ratedAmps ?? ""); put("qty", qty); put("df", 1);
        put("eta", { formula: `IF(${f("type")}="DOL",${A("eta")},"")`, result: eta });
        put("pf", { formula: `IF(${f("type")}="DOL",${A("pfMotor")},IF(${f("type")}="VFD",${A("pfVfd")},${A("pfFeeder")}))`, result: pf });
        put("cur", { formula: `IF(ISNUMBER(${f("amps")}),${f("amps")},IF(ISNUMBER(${f("kw")}),${f("kw")}*1000/(SQRT(3)*${A("voltage")}*${f("pf")}*IF(${f("eta")}="",1,${f("eta")})),""))`, result: cur });
        put("design", { formula: `IF(${f("cur")}="","",${f("cur")}*IF(${f("type")}="BLOCK",1,${A("mult")}))`, result: x.designA > 0 ? x.designA : "" });
        put("kvaEach", { formula: `IF(${f("cur")}="","",SQRT(3)*${A("voltage")}*${f("cur")}/1000)`, result: kvaEach });
        put("kva", { formula: `IF(${f("kvaEach")}="","",${f("kvaEach")}*${f("qty")})`, result: kva });
        put("kwT", { formula: `IF(${f("kva")}="","",${f("kva")}*${f("pf")})`, result: kwT });
        put("kvarT", { formula: `IF(${f("kva")}="","",SQRT(MAX(0,${f("kva")}^2-${f("kwT")}^2)))`, result: kvarT });
        put("dkw", { formula: `IF(${f("kwT")}="","",${f("kwT")}*${f("df")})`, result: typeof kwT === "number" ? kwT : "" });
        put("dkvar", { formula: `IF(${f("kvarT")}="","",${f("kvarT")}*${f("df")})`, result: typeof kvarT === "number" ? kvarT : "" });
        put("mult", { formula: `IF(${f("type")}<>"DOL","",IF(${f("starter")}="Star-delta",${A("startSd")},IF(${f("starter")}="Soft starter",${A("startSs")},${A("startDol")})))`, result: x.starting ? x.starting.multiple : "" });
        put("start", { formula: `IF(OR(${f("mult")}="",${f("cur")}=""),"",${f("cur")}*${f("mult")})`, result: x.starting ? x.starting.a : "" });
        put("sizing", x.standby ? "" : x.kva > 0 ? x.kva : "");
        put("status", "Preliminary");
        put("note", [x.note, x.protection.note, x.standby && x.replaces ? `Standby: replaces ${x.replaces}` : "", block ? "pf assumed" : ""].filter(Boolean).join("; "));
      }
    }
  }
  const first = HEAD + 1, last = r;
  ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: last, column: COLS.length } };
  const rng = (k: string) => `'${SHEET}'!$${L[k]}$${first}:$${L[k]}$${last}`;

  // ---------------- Load summary ----------------
  sum.getCell("A1").value = "Load summary (working loads; standby listed apart, not counted)"; sum.getCell("A1").font = { name: "Calibri", bold: true, size: 16 };
  sum.getCell("A2").value = "PRELIMINARY. Currents and kVA at the design voltage with the design-basis power factors and efficiency, so they differ from the Transformer sizing basis (433 V, efficiency 0.95, diversity and load factors); that kVA is shown beside for reference.";
  sum.getCell("A2").font = { name: "Calibri", italic: true, size: 11 };
  const SH = ["Set", "Bus section", "Feeders listed", "Connected kW", "Connected kvar", "Connected kVA", "Connected current (A)", "Transformer rating (kVA)", "Loading (%)", "Limit (%)", "Within limit",
    "Demand kW", "Demand kvar", "Demand kVA", "Standby kVA (not counted)", "kVA in the transformer sizing (reference)"];
  const SW = [7, 12, 10, 13, 13, 13, 13, 13, 11, 10, 11, 13, 13, 13, 14, 16];
  SH.forEach((h, i) => { const c = sum.getCell(4, i + 1); c.value = h; cell(c, ORANGE, true); sum.getColumn(i + 1).width = SW[i]; });
  sum.getRow(4).height = 48;
  let sr = 4;
  const sput = (col: number, value: ExcelJS.CellValue | { formula: string; result?: ExcelJS.CellValue }, fmt?: string, fill: string | undefined = CALC) => {
    const c = sum.getCell(sr, col); c.value = value as ExcelJS.CellValue; cell(c, fill, false, fmt);
  };
  const SF = (k: string, set: number, section: string | undefined, duty: string, at = sr) =>
    `SUMIFS(${rng(k)},${rng("set")},$A${at}${section ? `,${rng("section")},$B${at}` : ""},${rng("duty")},"${duty}")`;
  const roll = (t: { kw: number; kvar: number }, x: { kw: number; kvar: number }) => { t.kw += x.kw; t.kvar += x.kvar; };
  // values for the cached results
  const section = (sec: SldModel["sets"][number]["sections"][number]) => {
    let kw = 0, kvar = 0, standbyKva = 0;
    const listed = sec.feeders.length;
    for (const x of sec.feeders) {
      if (!(x.currentA > 0)) continue;
      const pf = x.type === "DOL" ? a.pfDol : x.type === "VFD" ? a.pfVfd : a.pfGeneral;
      const k = (SQ3 * model.secondaryV * x.currentA * (x.qty ?? 1)) / 1000;
      if (x.standby) { standbyKva += k; continue; }
      kw += k * pf; kvar += Math.sqrt(Math.max(0, k * k - (k * pf) ** 2));
    }
    return { kw, kvar, standbyKva, listed };
  };
  for (const set of model.sets) {
    const setTotals = { kw: 0, kvar: 0, standby: 0, listed: 0, sizing: 0 };
    const rowsOfSet: number[] = [];
    for (const sec of set.sections) {
      sr += 1; rowsOfSet.push(sr);
      const v = section(sec);
      roll(setTotals, v); setTotals.standby += v.standbyKva; setTotals.listed += v.listed; setTotals.sizing += sec.kva;
      const kva = Math.sqrt(v.kw ** 2 + v.kvar ** 2);
      sput(1, set.index, undefined, INPUT); sput(2, sec.name, undefined, INPUT);
      sput(3, { formula: `COUNTIFS(${rng("set")},$A${sr},${rng("section")},$B${sr})`, result: v.listed }, "0");
      sput(4, { formula: SF("kwT", set.index, sec.name, "Working"), result: v.kw }, "0.00");
      sput(5, { formula: SF("kvarT", set.index, sec.name, "Working"), result: v.kvar }, "0.00");
      sput(6, { formula: `SQRT(D${sr}^2+E${sr}^2)`, result: kva }, "0.00");
      sput(7, { formula: `F${sr}*1000/(SQRT(3)*${A("voltage")})`, result: (kva * 1000) / (SQ3 * model.secondaryV) }, "0.00");
      sput(8, { formula: A("rating"), result: model.ratingKva }, "#,##0");
      sput(9, { formula: `F${sr}/H${sr}*100`, result: (kva / model.ratingKva) * 100 }, "0.00");
      sput(10, { formula: `${A("limit")}*100`, result: model.normalLimit * 100 }, "0.00");
      sput(11, { formula: `IF(I${sr}<=J${sr},"Yes","No")`, result: (kva / model.ratingKva) * 100 <= model.normalLimit * 100 ? "Yes" : "No" });
      sput(12, { formula: SF("dkw", set.index, sec.name, "Working"), result: v.kw }, "0.00");
      sput(13, { formula: SF("dkvar", set.index, sec.name, "Working"), result: v.kvar }, "0.00");
      sput(14, { formula: `SQRT(L${sr}^2+M${sr}^2)`, result: kva }, "0.00");
      sput(15, { formula: SF("kva", set.index, sec.name, "Standby"), result: v.standbyKva }, "0.00");
      sput(16, { formula: SF("sizing", set.index, sec.name, "Working"), result: sec.kva }, "0.00");
    }
    // set total
    sr += 1;
    const [r1, r2] = [rowsOfSet[0], rowsOfSet[rowsOfSet.length - 1]];
    const kva = Math.sqrt(setTotals.kw ** 2 + setTotals.kvar ** 2);
    sput(1, set.index, undefined, INPUT); sput(2, "Set total", undefined, INPUT);
    sput(3, { formula: `SUM(C${r1}:C${r2})`, result: setTotals.listed }, "0");
    sput(4, { formula: `SUM(D${r1}:D${r2})`, result: setTotals.kw }, "0.00");
    sput(5, { formula: `SUM(E${r1}:E${r2})`, result: setTotals.kvar }, "0.00");
    sput(6, { formula: `SQRT(D${sr}^2+E${sr}^2)`, result: kva }, "0.00");
    sput(7, { formula: `F${sr}*1000/(SQRT(3)*${A("voltage")})`, result: (kva * 1000) / (SQ3 * model.secondaryV) }, "0.00");
    sput(8, { formula: `SUM(H${r1}:H${r2})`, result: model.ratingKva * set.size }, "#,##0");
    sput(9, { formula: `F${sr}/H${sr}*100`, result: (kva / (model.ratingKva * set.size)) * 100 }, "0.00");
    sput(10, "", undefined); sput(11, "", undefined);
    sput(12, { formula: `SUM(L${r1}:L${r2})`, result: setTotals.kw }, "0.00");
    sput(13, { formula: `SUM(M${r1}:M${r2})`, result: setTotals.kvar }, "0.00");
    sput(14, { formula: `SQRT(L${sr}^2+M${sr}^2)`, result: kva }, "0.00");
    sput(15, { formula: `SUM(O${r1}:O${r2})`, result: setTotals.standby }, "0.00");
    sput(16, { formula: `SUM(P${r1}:P${r2})`, result: setTotals.sizing }, "0.00");
    for (let c = 1; c <= 16; c++) sum.getCell(sr, c).font = { name: "Calibri", size: 11, bold: true };
  }

  // ---------------- Notes ----------------
  const lines: [string, string][] = [
    ["Status", "PRELIMINARY design. Not verified and not approved for construction."],
    ["Current", "Entered current wins; else kW x 1000 / (sqrt(3) x V x pf [x efficiency for motors]). VFD pf 0.9 without efficiency (VFD input current to be checked with the manufacturer). PMCC/IMCC block feeders: the stated current, quantity counted as in the sizing, pf assumed 0.7."],
    ["kVA, kW, kvar", "kVA = sqrt(3) x V x I / 1000 x quantity; kW = kVA x pf; kvar = sqrt(kVA^2 - kW^2). Section and set totals add kW and kvar, then kVA = sqrt(kW^2 + kvar^2)."],
    ["Demand", "Demand factor is an input per feeder (1.00 = no reduction). No demand or diversity factor is assumed here; the Transformer sizing has its own diversity and load factors, shown as the reference kVA."],
    ["Standby", "Standby (S) feeders are listed with their kVA but are not counted in the connected or demand load."],
    ["Loading", "Connected kVA / transformer rating x 100 against the normal limit (80 %) per bus section. The Transformer sizing remains the basis for the number and rating of transformers."],
    ["Number format", "Two decimals by number format; the values are not rounded."],
  ];
  notes.getCell("A1").value = "Notes"; notes.getCell("A1").font = { name: "Calibri", bold: true, size: 14 };
  lines.forEach(([k, v], i) => {
    const a1 = notes.getCell(3 + i, 1); a1.value = k; cell(a1, ORANGE, true);
    const b1 = notes.getCell(3 + i, 2); b1.value = v; cell(b1, undefined); b1.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    notes.getRow(3 + i).height = 48;
  });
  notes.getColumn(1).width = 18; notes.getColumn(2).width = 120;
  return wb;
}

export async function loadScheduleWorkbookBuffer(model: SldModel, a?: MccAssumptions, o?: { sourceName?: string }): Promise<ArrayBuffer> {
  const wb = buildLoadScheduleWorkbook(model, a, o);
  const clean = stripAuthor(new Uint8Array(await wb.xlsx.writeBuffer()));
  return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
}
