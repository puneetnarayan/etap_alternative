import { describe, expect, it } from "vitest";
import { checkHeaders, newLoadSheet, parseLoadSheet } from "..";

const req = (k: "pmcc" | "imcc") => checkHeaders(k).filter((h) => h.required).map((h) => h.label);
describe("column headers shown in the PMCC and IMCC drop zones", () => {
  it("required: what the reader needs; W/S only for the IMCC", () => {
    expect(req("pmcc")).toEqual(["Description", "Type", "Amps (A)", "kW", "Voltage (V)"]);
    expect(req("imcc")).toEqual(["Description", "W/S", "Type", "Amps (A)", "kW", "Voltage (V)"]);
  });
  it("leaving out a required PMCC column makes the reader refuse the sheet; an optional one does not", () => {
    const full = ["Description", "W/S", "Type", "Amps rating (A)", "kW rating (kW)", "Voltage level (V)", "Duty/standby group"];
    checkHeaders("pmcc").forEach((h, i) => {
      const sheet = [[], full.filter((_, n) => n !== i), ["a"]];
      const seen = checkHeaders("pmcc", sheet);
      expect(seen.filter((x) => !x.found).map((x) => x.id)).toEqual([h.id]);
      expect(parseLoadSheet(sheet as never).errors.length > 0).toBe(h.required);
    });
  });
  it("a list started in the app has them all", () => {
    for (const k of ["pmcc", "imcc"] as const) expect(checkHeaders(k, newLoadSheet(k)).every((h) => h.found)).toBe(true);
  });
});
