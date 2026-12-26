/** Excel report of the Connections page: the chosen item, and all connections of the ECR. */
import ExcelJS from "exceljs";
import { ifOff, supplies, suppliedBy, type Connections, type ConnLink } from "./connections";
import { tableSheet } from "./ecr-workbook";
import { stripAuthor } from "./mcc-workbook";

const SOURCE = { design: "Load lists and design", layout: "Layout app" } as const;
export function buildConnectionsWorkbook(project: string, ecr: string, c: Connections, id: string): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook(), item = c.nodes.get(id)!, name = (x: string) => c.nodes.get(x)!.name;
  wb.creator = ""; wb.lastModifiedBy = "";
  const sub = `${project} – ${ecr}. Connections only, nothing calculated. Preliminary: to be checked and approved by an engineer.`;
  const wide = (title: string, width = 38) => ({ title, width, left: true }), state = (l: ConnLink) => (l.normal ? "Normal" : `Other supply, open now: ${l.off}`);
  tableSheet(wb, sub, "Supplied by", `${item.name}: supplied by`, [wide("From"), wide("To"), wide("Switched by", 44), wide("State", 40), { title: "Known from", width: 24 }],
    suppliedBy(c, id).map((r) => (r.link ? [name(r.link.from), r.to.name, r.link.by, r.other && r.link.normal ? "Way to the other supply" : state(r.link), SOURCE[r.link.src]] : [r.gap, r.to.name, "", "", "Missing"])));
  tableSheet(wb, sub, "Supplies", `${item.name}: supplies`, [{ title: "Level", width: 8 }, wide("Item", 50), wide("Data", 30), { title: "Duty", width: 12 }, wide("Switched by", 44), wide("State", 40)],
    supplies(c, id).map((r) => [r.level + 1, r.node.name, r.node.sub, r.node.duty, r.link.by, state(r.link)]));
  const off = ifOff(c, id);
  tableSheet(wb, sub, "If switched off", `If ${item.name} is switched off`, [wide("Loses its supply", 50), wide("Data", 30), { title: "Duty", width: 12 }, wide("Other connection", 60)], [
    ...off.lost.map((r) => [r.node.name, r.loads ? `${r.loads} working loads` : r.node.sub, r.node.duty, r.ways.join("; or ") || "none"]),
    ...off.spare.map((n) => [n.name, n.sub, n.duty, "keeps its supply, but loses its other one"]),
  ]);
  tableSheet(wb, sub, "All connections", "All connections of the ECR", [wide("From"), wide("To", 50), wide("Switched by", 44), wide("State", 40), { title: "Known from", width: 24 }],
    [...c.nodes.keys()].flatMap((k) => [...(c.up.get(k) ?? []).map((l) => [name(l.from), name(l.to), l.by, state(l), SOURCE[l.src]]), ...(c.nodes.get(k)!.gap ? [[c.nodes.get(k)!.gap, name(k), "", "", "Missing"]] : [])]));
  return wb;
}
export async function connectionsWorkbookBuffer(project: string, ecr: string, c: Connections, id: string): Promise<ArrayBuffer> {
  const clean = stripAuthor(new Uint8Array(await buildConnectionsWorkbook(project, ecr, c, id).xlsx.writeBuffer()));
  return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
}
