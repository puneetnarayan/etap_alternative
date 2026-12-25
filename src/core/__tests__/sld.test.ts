import { describe, expect, it } from "vitest";
import { EMPTY_HV_DATA, drawSet, sanitizeHvData, DEFAULT_DESIGN_BASIS, DEFAULT_OPTIONS, sanitizeDesignBasis, pngScale, svgFileText, parseLoadSheet, parseStarter, buildSld, ctPrimaryFor, feederSchedule, incomerRuleA, renderSetSvg, sizeTransformers, type RawLoadRow, type SizingOptions } from "..";

const SQ3 = Math.sqrt(3);
const row = (o: Partial<RawLoadRow>): RawLoadRow => ({ rowNumber: 2, description: "x", type: "", voltageV: 433, status: "W", ...o });
const opts: SizingOptions = { ...DEFAULT_OPTIONS, ratingsKva: [2000] };

// Working: Pump A (DOL 100 kW, group P), Fans & Blowers (VFD 100 kW), Panel (feeder 400 A).  Standby: Pump A2 (DOL 100 kW, group P).
const rows = (standbyKw = 100): RawLoadRow[] => [
  row({ rowNumber: 2, description: "Pump A", type: "DOL", kw: 100, group: "P" }),
  row({ rowNumber: 3, description: "Fans & Blowers", type: "VFD", kw: 100 }),
  row({ rowNumber: 4, description: "Panel", type: "Feeder", amps: 400 }),
  row({ rowNumber: 5, description: "Pump A2", type: "DOL", kw: standbyKw, group: "P", status: "S" }),
];
const model = (r = rows(), s = {}) => buildSld(sizeTransformers(r, 433, opts), r, opts, s)!;

describe("SLD model (hand-calculated)", () => {
  it("uses the sizing result unchanged: 3 transformers of 2000 kVA, rated current 2000 kVA / (sqrt(3) x 415 V)", () => {
    const m = model();
    expect(m.transformers).toBe(3);
    expect(m.sets).toHaveLength(1);
    expect(m.sets[0].sections.map((s) => s.name)).toEqual(["T1", "T2", "T3"]);
    expect(m.secondaryV).toBe(415); // the 433 V level is shown and calculated at the 415 V design voltage
    expect(m.ratedCurrentA).toBeCloseTo((2000 * 1000) / (SQ3 * 415), 6); // 2782.6 A
    // working kVA: 100/0.665 + 100/0.855 + sqrt(3) x 433 x 400 / 1000
    expect(m.sets[0].kva).toBeCloseTo(100 / 0.665 + 100 / 0.855 + (SQ3 * 433 * 400) / 1000, 6);
  });

  it("feeder breakers and protection follow the design basis: 415 V, pf 0.85, eta 0.94, design = current x 1.25", () => {
    const f = model().sets[0].sections.flatMap((s) => s.feeders);
    const pump = f.find((x) => x.description === "Pump A")!;
    expect(pump.currentA).toBeCloseTo(100000 / (SQ3 * 415 * 0.85 * 0.94), 6); // 174.1 A
    expect(pump.breaker.ratingA).toBe(250); // design 217.7 A -> 250 A MCCB
    expect(pump.starter).toBe("DOL");
    expect(pump.protection).toMatchObject({ device: "MCCB", release: "Thermal-magnetic", poles: 3, ctRatio: "250/1/1" }); // 100 kW: thermal-magnetic MCCB, 3P
    expect(pump.starting!.a).toBeCloseTo(174.12 * 6, 1); // DOL 6 x
    const vfd = f.find((x) => x.description === "Fans & Blowers")!; // 100000 / (sqrt(3) x 415 x 0.9) = 154.6 A, design 193.2 A
    expect(vfd.breaker.ratingA).toBe(200);
    expect(vfd.protection).toMatchObject({ device: "MCCB", release: "Electronic LSIG", poles: 4, ctRatio: "200/1/1" });
    expect(vfd.starting).toBeUndefined();
    const panel = f.find((x) => x.description === "Panel")!; // 400 x 1.25 = 500 A -> 630 A EDO ACB, CT 750
    expect(panel.breaker).toMatchObject({ kind: "EDO ACB", ratingA: 630 });
    expect(panel.protection).toMatchObject({ device: "EDO ACB", release: "Electronic LSIG", poles: 4, ctRatio: "750/1/1" });
    expect(panel.starter).toBeUndefined();
    expect(panel.ctPrimaryA).toBe(750);
  });

  it("incomer and coupler ACB by the rule (2000 kVA 3200 A, 2500 kVA 3600 A, none at 690 V); CT from the standard primaries", () => {
    const m = model();
    expect([m.incomerAcbA, m.couplerAcbA, m.incomerCtA]).toEqual([3200, 3200, 3200]);
    expect(incomerRuleA(2500, 433)).toBe(3600);
    expect(ctPrimaryFor(3600)).toBe(4000); // 3600 A is not a standard CT primary in the list: next one is used
    expect(incomerRuleA(4000, 690)).toBeUndefined();
    expect(incomerRuleA(1600, 433)).toBeUndefined();
    expect(model(rows(), { incomerAcbA: 4000 }).incomerAcbA).toBe(4000); // an explicit rating wins
  });

  it("starter method: a column wins; above 200 kW a DOL motor is a soft starter; under 100 kW is an MPCB; soft starter 1.5 x, star-delta 2.5 x", () => {
    const r = [
      row({ rowNumber: 2, description: "Small", type: "DOL", kw: 30, tag: "M-1" }),
      row({ rowNumber: 3, description: "Big", type: "DOL", kw: 250 }),
      row({ rowNumber: 4, description: "SD", type: "DOL", kw: 110, starter: "Star delta" }),
    ];
    const f = model(r).sets.flatMap((s) => s.sections.flatMap((x) => x.feeders));
    const small = f.find((x) => x.description === "Small")!;
    expect(small.tag).toBe("M-1");
    expect(small.protection).toMatchObject({ device: "MPCB", release: "Thermal-magnetic", poles: 3 });
    const big = f.find((x) => x.description === "Big")!; // 250 kW: 250000 / 574.32 = 435.3 A, design 544 A -> 630 A EDO ACB with LSIG, 4P (a motor ACB is 4P)
    expect(big.starter).toBe("Soft starter");
    expect(big.starting!.multiple).toBe(1.5);
    expect(big.protection).toMatchObject({ device: "EDO ACB", release: "Electronic LSIG", poles: 4 });
    const sd = f.find((x) => x.description === "SD")!;
    expect(sd.starter).toBe("Star-delta");
    expect(sd.starting!.multiple).toBe(2.5);
    expect(sd.protection.device).toBe("MCCB"); // 110 kW: 191.5 A, design 239 A -> 250 A MCCB thermal-magnetic
  });

  it("a standby feeder is drawn on a different section from its working partner, and is not in the sizing", () => {
    const withS = model();
    const without = model(rows().slice(0, 3));
    expect(withS.sets[0].kva).toBeCloseTo(without.sets[0].kva, 9);
    expect(withS.standbyCount).toBe(1);
    const secs = withS.sets[0].sections;
    const partner = secs.find((s) => s.feeders.some((f) => f.description === "Pump A"))!;
    const sb = secs.find((s) => s.feeders.some((f) => f.description === "Pump A2"))!;
    expect(sb.name).not.toBe(partner.name);
    const f = sb.feeders.find((x) => x.description === "Pump A2")!;
    expect(f.standby).toBe(true);
    expect(f.kva).toBe(0);
    expect(f.standbyKva).toBeCloseTo(100 / 0.665, 6);
    expect(sb.kvaWithStandby).toBeCloseTo(sb.kva + 100 / 0.665, 6);
  });

  it("standby ON: the standby replaces its working duty partner, so the set load is unchanged when they are equal", () => {
    const m = model();
    const secs = m.sets[0].sections;
    const partner = secs.find((s) => s.feeders.some((f) => f.description === "Pump A"))!;
    const sb = secs.find((s) => s.feeders.some((f) => f.description === "Pump A2"))!;
    const kva = 100 / 0.665; // both are 100 kW DOL
    expect(partner.feeders.find((f) => f.description === "Pump A")!.replacedBy).toBe("Pump A2");
    expect(sb.feeders.find((f) => f.description === "Pump A2")!.replaces).toBe("Pump A");
    expect(partner.offKva).toBeCloseTo(kva, 6);
    expect(partner.kvaWithStandby).toBeCloseTo(partner.kva - kva, 6); // the partner is off
    expect(sb.kvaWithStandby).toBeCloseTo(sb.kva + kva, 6); // the standby is on
    expect(m.sets[0].kvaWithStandby).toBeCloseTo(m.sets[0].kva, 6); // nothing is added to the set
  });

  it("a standby with no working partner (no group) adds its kVA", () => {
    const r = rows().map((x) => (x.status === "S" ? { ...x, group: undefined } : x));
    const m = model(r);
    expect(m.sets[0].kvaWithStandby).toBeCloseTo(m.sets[0].kva + 100 / 0.665, 6);
    expect(m.sets[0].sections.flatMap((s) => s.feeders).some((f) => f.replaces)).toBe(false);
  });

  it("the standby check fails when a section with the standby ON is above 80 % of 2000 kVA (1600 kVA)", () => {
    const m = model(rows(1000)); // standby 1000 kW DOL = 1503.8 kVA; the least-loaded other section already carries more than 96 kVA
    const sb = m.sets[0].sections.find((s) => s.standbyKva > 0)!;
    expect(sb.standbyKva).toBeCloseTo(1000 / 0.665, 6);
    expect(sb.withinLimit).toBe(true);
    expect(sb.withinLimitWithStandby).toBe(false); // > 1600 kVA
    expect(m.sets[0].withinLimitWithStandby).toBe(false);
  });
});

describe("load list columns for SLD v2", () => {
  it("reads optional Tag and Starter method columns; unknown starter text is ignored", () => {
    const p = parseLoadSheet([["Description", "Type", "Amps rating (A)", "kW rating (kW)", "Voltage level (V)", "Tag no.", "Starter method"], ["Pump", "DOL", null, 110, 433, "P-101", "Y-D"]]);
    expect(p.errors).toEqual([]);
    expect(p.rows[0]).toMatchObject({ tag: "P-101", starter: "Y-D", voltageV: 433 });
    expect(["DOL", "Star delta", "Y-D", "Soft starter", "SS", "VFD", "xyz", ""].map(parseStarter)).toEqual(["DOL", "Star-delta", "Star-delta", "Soft starter", "Soft starter", "VFD", undefined, undefined]);
  });
});

describe("editable design basis", () => {
  it("sanitize: invalid or missing values fall back to the defaults; valid ones are kept", () => {
    expect(sanitizeDesignBasis(undefined)).toEqual(DEFAULT_DESIGN_BASIS);
    expect(sanitizeDesignBasis("junk")).toEqual(DEFAULT_DESIGN_BASIS);
    const s = sanitizeDesignBasis({ startingMultiple: { DOL: 7, "Soft starter": -1 }, thermalMagneticMccbFromKw: 90, motorPoles: 5, ct: { protectionClass: "PX", meteringSecondaryA: 9 }, incomerAcbByKva: { 1600: 2500, bad: 3, 1000: -1 } });
    expect(s.startingMultiple).toEqual({ DOL: 7, "Star-delta": 2.5, "Soft starter": 1.5 });
    expect(s.thermalMagneticMccbFromKw).toBe(90);
    expect(s.motorPoles).toBe(3); // 5 poles is not accepted
    expect(s.ct).toMatchObject({ protectionClass: "PX", meteringSecondaryA: 1, meteringClass: "0.5" });
    expect(s.incomerAcbByKva).toEqual({ 1600: 2500 });
  });

  it("the settings drive the model and the drawing: MPCB / MCCB limit, starting multiple, soft starter size, CT classes, spare runs, incomer rule", () => {
    const basis = sanitizeDesignBasis({
      thermalMagneticMccbFromKw: 150, mpcbMaxA: undefined, softStarterAboveKw: 90, startingMultiple: { "Soft starter": 2 }, spareRuns: 2,
      ct: { meteringClass: "1", protectionClass: "PS", protectionSecondaryA: 5 }, incomerAcbByKva: { 2000: 2500 },
    });
    const r = [row({ rowNumber: 2, description: "P100", type: "DOL", kw: 100 }), row({ rowNumber: 3, description: "P120", type: "DOL", kw: 120 })];
    const m = buildSld(sizeTransformers(r, 433, opts), r, opts, { basis })!;
    const f = m.sets.flatMap((x) => x.sections.flatMap((y) => y.feeders));
    const p100 = f.find((x) => x.description === "P100")!;
    expect(p100.protection.device).toBe("MPCB"); // below the new 150 kW limit
    expect(p100.starter).toBe("Soft starter"); // above the new 90 kW
    expect(p100.starting!.multiple).toBe(2);
    expect(p100.protection.ctRatio).toBe("250/1/5"); // 100 kW: design 217.7 A -> 250 A breaker
    expect([m.incomerAcbA, m.couplerAcbA]).toEqual([2500, 2500]);
    const svg = renderSetSvg(m, m.sets[0]).svg;
    expect(svg).toContain("CT 250/1/5");
    expect(svg).toContain("+2 spare run");
    expect(svg).toContain("class PS");
    expect(svg).toContain("MPCB below 150 kW");
  });
});

describe("MPCB maximum rating", () => {
  const r = [row({ rowNumber: 2, description: "Small pump", type: "DOL", kw: 11 }), row({ rowNumber: 3, description: "Pump 55", type: "DOL", kw: 55 })];
  const dev = (mpcbMaxA?: number) => {
    const b = sanitizeDesignBasis({ mpcbMaxA });
    const m = buildSld(sizeTransformers(r, 433, opts), r, opts, { basis: b })!;
    const f = m.sets.flatMap((x) => x.sections.flatMap((y) => y.feeders));
    return ["Small pump", "Pump 55"].map((n) => f.find((x) => x.description === n)!.protection);
  };
  it("no limit by default; a larger breaker below the kW limit becomes a thermal-magnetic MCCB with a note; invalid values are ignored", () => {
    expect(sanitizeDesignBasis({}).mpcbMaxA).toBe(100); // project default
    expect(sanitizeDesignBasis({ mpcbMaxA: -5 }).mpcbMaxA).toBeUndefined(); // present but invalid: no limit
    expect(sanitizeDesignBasis({ mpcbMaxA: undefined }).mpcbMaxA).toBeUndefined();
    expect(dev().map((p) => p.device)).toEqual(["MPCB", "MPCB"]); // no limit: 11 kW 25 A, 55 kW 125 A breaker
    expect(dev(100).map((x) => x.device)).toEqual(["MPCB", "MCCB"]); // the default 100 A: 125 A is above it
    const p = dev(63); // 11 kW stays MPCB (25 A); 55 kW has a 125 A breaker: above 63 A
    expect(p.map((x) => x.device)).toEqual(["MPCB", "MCCB"]);
    expect(p[1].release).toBe("Thermal-magnetic");
    expect(p[1].note).toContain("above the MPCB maximum 63 A");
    expect(p[1].poles).toBe(3);
  });
});

describe("SLD exports", () => {
  it("SVG file starts with the XML declaration and is the drawing itself; PNG scale is 2 unless the drawing is huge", () => {
    const m = model();
    const { svg, width, height } = renderSetSvg(m, m.sets[0]);
    const file = svgFileText(svg);
    expect(file.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg ')).toBe(true);
    expect(file).toContain(svg);
    expect(width).toBeGreaterThan(0);
    expect(pngScale(2000, 1500)).toBe(2);
    expect(pngScale(10000, 1500)).toBe(1.6); // 16000 / 10000
    expect(pngScale(40000, 1500)).toBe(1);
    expect(height).toBeGreaterThan(0);
  });
});

describe("SLD drawing", () => {
  it("shows what is known and says what is not: 'to be provided' for incomer and coupler ACBs, standby not counted", () => {
    const m = { ...model(), incomerAcbA: undefined, incomerCtA: undefined, couplerAcbA: undefined, couplerCtA: undefined };
    const { svg } = renderSetSvg(m, m.sets[0]);
    expect(svg).toContain("ACB: to be provided");
    expect(svg).toContain("CT: TBD");
    expect(svg).toContain("not counted");
    expect(svg).toContain("Fans &amp;");
    expect(svg).not.toMatch(/undefined|NaN/);
  });
  it("with the incomer rating given the ACB and CT are drawn; the standby ON switch shows the check", () => {
    const m = model(rows(1000), { incomerAcbA: 3200, couplerAcbA: 3200 });
    const { svg } = renderSetSvg(m, m.sets[0], { standbyOn: true });
    expect(svg).toContain("EDO ACB 3,200 A");
    expect(svg).toContain("CT 3200/1/1");
    expect(svg).toContain("6.6/0.415 kV");
    expect(svg).toContain("MCCB TM 3P");
    expect(svg).toContain("MCCB LSIG 4P");
    expect(svg).toContain(">MPR<");
    expect(svg).toContain("+1 spare run");
    expect(svg).toContain("OVER the limit");
    expect(svg).toContain("STANDBY 1,504 kVA");
    expect(svg).toContain(">replaces<");
    expect(svg).toContain(">Pump A<");
    expect(svg).toContain("OFF: standby ON");
    expect(renderSetSvg(m, m.sets[0]).svg).not.toContain("OVER the limit");
  });
  it("the feeder schedule lists every drawn feeder, standby marked", () => {
    const m = model();
    const rowsOut = feederSchedule(m.sets[0]);
    expect(rowsOut).toHaveLength(4);
    expect(rowsOut.some((r) => r[2] === "Pump A2 (standby)")).toBe(true);
  });
});

describe("SLD drawing, second style (HV side and relays)", () => {
  const count = (s: string, t: string) => s.split(t).length - 1;
  it("draws every transformer, coupler and feeder of the set, with the same LV figures as the model", () => {
    const m = model(rows(), { incomerAcbA: 3200, couplerAcbA: 3200 });
    const { svg } = drawSet(m, m.sets[0], { style: "ansi" });
    expect(count(svg, ">INCOMER ACB<")).toBe(3);
    expect(count(svg, ">3,200 A EDO<")).toBe(5); // 3 incomers, 2 couplers
    expect(count(svg, ">87<")).toBe(3);
    expect(svg).toContain("trips the HV breaker and the LV incomer ACB");
    expect(svg.match(/ 490 H\d+ V750 H/g)).toHaveLength(3); // 86 to the incomer ACB, per transformer
    expect(count(svg, ">MPR<")).toBe(4); // one relay per feeder
    expect(svg).toContain(">MCCB TM 3P<");
    expect(svg).toContain(">ACB LSIG 4P<");
    expect(svg).toContain(">750/1/1<");
    expect(svg).toContain(">STANDBY<");
    expect(svg).toContain("Fans &amp; Blowers");
    expect(svg).not.toMatch(/undefined|NaN/);
  });
  it("shows TBP for what is not given, the typed value when given, escaped", () => {
    const m = model();
    const blank = drawSet(m, m.sets[0], { style: "ansi" }).svg;
    expect(blank).toContain(">HV CB  TBP A<");
    expect(blank).toContain(">Z% = TBP<");
    const svg = drawSet(m, m.sets[0], { style: "ansi", hv: { ...EMPTY_HV_DATA, zPct: "6.25", hvCable: "3C<240>" } }).svg;
    expect(svg).toContain(">Z% = 6.25<");
    expect(svg).toContain("3C&lt;240&gt;");
  });
  it("transformer details of the ECR page, in both styles, each at its own transformer", () => {
    const m = model(), trafos = { T1: { tag: "TR-<01>", ratio: "6.6/0.433", vector: "Yyn0", impedance: "6.25 %", make: "Make A", remarks: "outdoor ".repeat(40) }, T2: { impedance: "5" } };
    const hv = { ...EMPTY_HV_DATA, zPct: "7" }, wye = "v-8 l-7 -7";
    const a = drawSet({ ...m, trafos }, m.sets[0], { style: "ansi", hv }).svg, i = drawSet({ ...m, trafos }, m.sets[0], {}).svg;
    for (const svg of [a, i]) for (const t of ["TR-&lt;01&gt;", "Ratio 6.6/0.433", "Yyn0", "Make A"]) expect(count(svg, `>${t}<`)).toBe(1);
    expect(a).toContain(">Z% = 6.25<"); expect(a).toContain(">Z% = 5<"); expect(a).toContain(">Z% = 7<"); // typed there first, then the common value
    expect(count(a, wye)).toBe(2); // no delta / earthed-star symbol at the Yyn0 transformer
    expect(i).toContain(">Z = 6.25 %<"); expect(i).toMatch(/>outdoor[^<]*\.\.\.</);
    expect(drawSet({ ...m, trafos: {} }, m.sets[0], {}).svg).toBe(drawSet(m, m.sets[0], {}).svg); // nothing typed: as before
  });
  it("one transformer alone: only its feeders, and where its couplers go", () => {
    const m = model();
    const { svg, width } = drawSet(m, m.sets[0], { style: "ansi", section: 1 });
    expect(count(svg, ">INCOMER ACB<")).toBe(1);
    expect(count(svg, ">MPR<")).toBe(m.sets[0].sections[1].feeders.length);
    expect(svg).toContain(">to T1<");
    expect(svg).toContain(">to bus T3<");
    expect(width).toBeLessThan(drawSet(m, m.sets[0], { style: "ansi" }).width);
  });
  it("standby ON shows the same check as the first style; the first style is unchanged by the dispatcher", () => {
    const m = model(rows(1000));
    const svg = drawSet(m, m.sets[0], { style: "ansi", standbyOn: true }).svg;
    expect(svg).toContain("OVER the limit");
    expect(svg).toContain(">STANDBY 1,504 kVA<");
    expect(svg).toContain(">OFF: standby ON<");
    expect(drawSet(m, m.sets[0], { standbyOn: true }).svg).toBe(renderSetSvg(m, m.sets[0], { standbyOn: true }).svg);
  });
  it("a load with no breaker selection is marked REVIEW, and stored HV values are cleaned", () => {
    const m = model();
    const f = m.sets[0].sections[0].feeders[0];
    f.breaker = { kind: "REVIEW", status: "review", message: "x" };
    const { svg } = drawSet(m, m.sets[0], { style: "ansi" });
    expect(svg).toContain(">REVIEW<");
    expect(svg).toContain(`>${Math.round(f.designA).toLocaleString("en-US")} A req.<`);
    expect(sanitizeHvData({ hvBusA: "123456789012", zPct: 6, other: "x" })).toEqual({ ...EMPTY_HV_DATA, hvBusA: "12345678" });
    expect(sanitizeHvData(null)).toEqual(EMPTY_HV_DATA);
  });
});
