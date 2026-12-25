import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { designImccs, feederMetering, imccNetwork, parseImccLoadList, renderImccSvg, sanitizeDesignBasis } from "..";
import { imccWorkbookBuffer } from "../imcc-workbook";

const HEAD = ["Description", "W/S", "Type", "Amps rating (A)", "kW rating (kW)", "Voltage level (V)"];
const list = (n: number) => [HEAD, ["Big", "W", "Feeder", 100, null, 433], ["Spare motor", "Spare", "DOL", null, 30, 433], ["Drive", "S", "VFD", null, 30, 433], ...Array.from({ length: n - 3 }, (_, i) => [`M${i}`, "W", "DOL", 2, null, 433])];
const one = (n: number) => designImccs(parseImccLoadList(list(n)).loads).imccs[0];

describe("CT, MPR and Ethernet switches of an IMCC", () => {
  it("one MPR for every feeder, standby and spare too; 24 ports with 15 % spare; ACBs on a separate switch", () => {
    expect(imccNetwork(one(20))).toEqual({ relays: 20, sparePorts: 3, portsPerSwitch: 24, relaySwitches: 1, acbs: 3, mfms: 22, mfmSparePorts: 5, mfmPortsPerSwitch: 24, acbMfmSwitches: 2 }); // 22 + 3 ACBs + 5 = 30 ports
    expect(imccNetwork(one(15)).acbMfmSwitches).toBe(1); // 17 + 3 + 4 = 24 ports, exactly one switch
    expect(imccNetwork(one(16)).acbMfmSwitches).toBe(2); // 18 + 3 + 5 = 26
    expect(imccNetwork(one(21)).relaySwitches).toBe(2); // 21 + 4 = 25 ports
    expect(imccNetwork(one(21), sanitizeDesignBasis({ profinetSwitch: { ports: 48, sparePct: 15 } })).relaySwitches).toBe(1);
  });
  it("the CT follows the breaker; the relay protects motors, but only measures on VFD and other feeders", () => {
    const [big, motor, drive] = one(5).bus.loads;
    expect(big.breaker!.ratingA).toBe(125); // 100 A x 1.25
    expect(feederMetering(big)).toMatchObject({ ctPrimaryA: 150, ctText: "CT 150/1/1", relayUse: "Current measurement to PLC only" });
    expect(feederMetering(motor).relayUse).toMatch(/protection/i);
    expect(feederMetering(drive).relayUse).toMatch(/only/);
  });
  it("on the drawing: one MPR per feeder, none at the incomers and the coupler", () => {
    const { svg } = renderImccSvg(one(5), { voltageV: 433 });
    expect(svg.match(/>MPR</g)).toHaveLength(5);
    expect(svg.match(/>CT \d+\/1\/1</g)).toHaveLength(2);
    expect(svg.match(/>CT: TBD</g)).toHaveLength(3); // breakers below 100 A
    expect(svg).toContain("5 MPR + 1 spare ports = 1 switch of 24 ports");
  });
  it("in the Excel file", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await imccWorkbookBuffer(designImccs(parseImccLoadList(list(21)).loads)));
    const ws = wb.getWorksheet("CT, MPR and switches")!;
    expect(ws.getRow(10).getCell(2).value).toBe(21);
    expect((ws.getRow(10).getCell(5).value as { result: number }).result).toBe(2);
    expect((ws.getRow(10).getCell(8).value as { result: number }).result).toBe(2);
    expect(ws.getRow(14).getCell(6).value).toBe("150/1/1");
  });
});
