import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, appendFeedersToSheet, buildSld, designImccs, equipmentLines, imccFeederRows, imccSupply, parseImccLoadList, parseLoadSheet, sameBus, sizeTransformers } from "..";

const HEAD = ["Description", "W/S", "Type", "Amps rating (A)", "kW rating (kW)", "Voltage level (V)"];
const imccs = (n: number) => designImccs(parseImccLoadList([HEAD, ...Array.from({ length: n }, (_, i) => [`M${i}`, "W", "DOL", 60, null, 433])]).loads);
const pmcc = (set: ReturnType<typeof imccs>, loads = 10, auto = true) => {
  const sheet = [HEAD, ...Array.from({ length: loads }, (_, i) => [`Fdr ${i}`, "W", "Feeder", 400, null, 433])];
  const rows = parseLoadSheet((auto ? appendFeedersToSheet(sheet, imccFeederRows(set)) : sheet) as never).rows;
  return buildSld(sizeTransformers(rows, 433, { ...DEFAULT_OPTIONS, ratingsKva: [2000] }), rows, { ...DEFAULT_OPTIONS, ratingsKva: [2000] });
};
const on = { autoFeeders: true, hasPmccList: true };

describe("Incomer 2 of every IMCC is an outgoing of the PMCC", () => {
  it("every IMCC, through to the drawing and the BOQ: standby, on another bus than Incomer 1, with a breaker", () => {
    for (const n of [5, 30, 60]) {
      const set = imccs(n), m = pmcc(set)!, s = imccSupply(set, m, on);
      expect(s).toHaveLength(2 * set.imccs.length);
      expect(s.filter((x) => x.missing)).toEqual([]);
      expect(sameBus(s)).toEqual([]);
      for (const x of s) { expect(x.standby).toBe(x.incomer === 2); expect(x.breakerA).toBeGreaterThan(0); }
      const breakers = equipmentLines(m).filter((l) => l.category === "Outgoing breaker").map((l) => l.feeder);
      for (const i of set.imccs) expect(breakers).toContain(`${i.tag} Incomer 2`);
    }
  });
  it("a missing one is named with its reason", () => {
    const set = imccs(5);
    expect(imccSupply(set, pmcc(set, 10, false), { ...on, autoFeeders: false }).map((x) => x.missing)).toEqual(Array(2).fill("the switch Automatic PMCC feeders is OFF"));
    expect(imccSupply(set, null, { ...on, hasPmccList: false })[1].missing).toMatch(/no PMCC load list/);
    expect(imccSupply(set, pmcc(set, 10, false), on)[1].missing).toMatch(/not found/);
  });
});
