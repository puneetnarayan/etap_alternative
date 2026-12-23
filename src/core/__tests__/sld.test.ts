import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, buildSld, feederSchedule, renderSetSvg, sizeTransformers, type RawLoadRow, type SizingOptions } from "..";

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
  it("uses the sizing result unchanged: 3 transformers of 2000 kVA, rated current 2000 kVA / (sqrt(3) x 433 V)", () => {
    const m = model();
    expect(m.transformers).toBe(3);
    expect(m.sets).toHaveLength(1);
    expect(m.sets[0].sections.map((s) => s.name)).toEqual(["T1", "T2", "T3"]);
    expect(m.ratedCurrentA).toBeCloseTo((2000 * 1000) / (SQ3 * 433), 6); // 2666.9 A
    // working kVA: 100/0.665 + 100/0.855 + sqrt(3) x 433 x 400 / 1000
    expect(m.sets[0].kva).toBeCloseTo(100 / 0.665 + 100 / 0.855 + (SQ3 * 433 * 400) / 1000, 6);
  });

  it("feeder breakers follow the MCC rules: design = current x 1.25", () => {
    const f = model().sets[0].sections.flatMap((s) => s.feeders);
    const pump = f.find((x) => x.description === "Pump A")!;
    expect(pump.currentA).toBeCloseTo(100000 / (SQ3 * 433 * 0.7 * 0.93), 6); // 204.8 A
    expect(pump.breaker.ratingA).toBe(400); // design 256 A -> next MCCB above 250 A
    expect(f.find((x) => x.description === "Fans & Blowers")!.breaker.ratingA).toBe(200); // 148.2 x 1.25 = 185 A
    const panel = f.find((x) => x.description === "Panel")!; // 400 x 1.25 = 500 A -> 630 A EDO ACB, CT 750/1 A
    expect(panel.breaker.kind).toBe("EDO ACB");
    expect(panel.breaker.ratingA).toBe(630);
    expect(panel.ctPrimaryA).toBe(750);
    expect(pump.ctPrimaryA).toBeUndefined();
  });

  it("incomer and coupler ratings stay blank until given; given, they get a CT with a 1 A secondary", () => {
    const blank = model();
    expect(blank.incomerAcbA).toBeUndefined();
    expect(blank.incomerCtA).toBeUndefined();
    const given = model(rows(), { incomerAcbA: 3200, couplerAcbA: 3200 });
    expect(given.incomerCtA).toBe(3200);
    expect(given.couplerCtA).toBe(3200);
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

describe("SLD drawing", () => {
  it("shows what is known and says what is not: 'to be provided' for incomer and coupler ACBs, standby not counted", () => {
    const m = model();
    const { svg } = renderSetSvg(m, m.sets[0]);
    expect(svg).toContain("ACB: to be provided");
    expect(svg).toContain("CT: to be provided");
    expect(svg).toContain("STANDBY (not counted)");
    expect(svg).toContain("Fans &amp;");
    expect(svg).not.toMatch(/undefined|NaN/);
  });
  it("with the incomer rating given the ACB and CT are drawn; the standby ON switch shows the check", () => {
    const m = model(rows(1000), { incomerAcbA: 3200, couplerAcbA: 3200 });
    const { svg } = renderSetSvg(m, m.sets[0], { standbyOn: true });
    expect(svg).toContain("EDO ACB 3,200 A");
    expect(svg).toContain("CT 3200/1 A");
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
    expect(rowsOut.some((r) => r[1] === "Pump A2 (standby)")).toBe(true);
  });
});
