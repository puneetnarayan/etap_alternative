import { addEquipment, connect, type AddOptions } from "./commands";
import { newProject, type EditorProject } from "./model";

/** An example to explore: 33 kV supplies, 33/6.6 kV and 6.6/0.415 kV transformers, two bus sections with couplers, ten feeders. Values are made up. */
export function exampleProject(): EditorProject {
  let p = newProject("Example plant (made-up values)");
  p = { ...p, sheets: [{ ...p.sheets[0], name: "Main distribution" }] };
  const sheet = p.sheets[0].id;
  const add = (type: string, x: number, y: number, o: AddOptions = {}) => { const r = addEquipment(p, type, sheet, x, y, o); p = r.project; return r.id; };
  const join = (a: string, ta: string, b: string, tb: string) => { const r = connect(p, { equipmentId: a, term: ta }, { equipmentId: b, term: tb }); if (r.error) throw new Error(r.error); p = r.project; };
  const chain = (...items: string[]) => items.slice(1).forEach((b, i) => join(items[i], "out", b, "in"));
  const side = (cx: number, n: number) => {
    const grid = add("grid", cx, 90, { name: `Incomer ${n}`, voltageKv: 33 });
    const vcb = add("vcb", cx, 160, { props: { ratedA: 1250 } });
    const ct = add("ct", cx, 220, { props: { primaryA: 300, secondaryA: 1 } });
    const relay = add("relay", cx + 60, 220, { props: { functions: "50/51" } });
    const tr = add("tx2", cx, 290, { voltageKv: 33, props: { kva: 10000, lvKv: 6.6 } });
    const vcb2 = add("vcb", cx, 370, { props: { ratedA: 1250 } });
    const hv = add("busbar", cx, 420, { name: `6.6 kV bus ${n === 1 ? "A" : "B"}`, voltageKv: 6.6, len: 520, props: { ratedA: 1250 } });
    const vcb3 = add("vcb", cx, 470, { props: { ratedA: 630 } });
    const tr2 = add("txdist", cx, 550, { voltageKv: 6.6, props: { kva: 2000, lvKv: 0.415 } });
    const acb = add("acb", cx, 630, { props: { ratedA: 3200 } });
    const lv = add("busbar", cx, 690, { name: `415 V bus ${n === 1 ? "A" : "B"}`, voltageKv: 0.415, len: 640, props: { ratedA: 3200 } });
    chain(grid, vcb, ct, tr, vcb2);
    join(ct, "sec", relay, "in");
    join(vcb2, "out", hv, "bar"); join(hv, "bar", vcb3, "in");
    chain(vcb3, tr2, acb);
    join(acb, "out", lv, "bar");
    const kinds = n === 1 ? ["dol", "vfd", "softstarter", "dol", "load"] : ["dol", "stardelta", "vfd", "dol", "load"];
    kinds.forEach((k, i) => {
      const x = cx - 260 + i * 130;
      const cb = add("mccb", x, 740, { props: { ratedA: [100, 250, 400, 63, 250][i] } });
      join(lv, "bar", cb, "in");
      const next = add(k, x, 810, k === "load" ? { name: "Lighting board" } : { props: { kw: [45, 110, 200, 22][i] } });
      join(cb, "out", next, "in");
      if (k !== "load") join(next, "out", add("motor", x, 890, { name: ["Cooling pump", "ID fan", "Mill drive", "Conveyor"][i], props: { kw: [45, 110, 200, 22][i] } }), "in");
    });
    return { hv, lv };
  };
  const a = side(400, 1), b = side(1200, 2);
  const c1 = add("vcb", 800, 420, { rot: 270, name: "Bus coupler" }), c2 = add("acb", 800, 690, { rot: 270, name: "Bus coupler", props: { ratedA: 3200 } });
  join(a.hv, "bar", c1, "in"); join(c1, "out", b.hv, "bar");
  join(a.lv, "bar", c2, "in"); join(c2, "out", b.lv, "bar");
  return p;
}
