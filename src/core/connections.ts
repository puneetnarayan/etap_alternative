import { isLvPanel } from "./equipment";
import { busId, imccId, type FeederRow } from "./feeder-rows";
import type { Ecr, EcrSummary } from "./plant";

/**
 * What is connected to what in one ECR, and tracing along it (docs/connections.md). Only connections that the load lists, the design or the layout app
 * have; a missing one stays a gap. Nothing is calculated: no currents, and not whether another supply can carry a load.
 */
export type NodeKind = "trafo" | "board" | "bus" | "incomer" | "imcc" | "load" | "off" | "panel";
export interface ConnNode {
  id: string; kind: NodeKind; name: string; /** Second line: rating or type. */ sub: string; /** Where it is. */ place: string; duty: string;
  /** The panel of the ECR it belongs to. */ panel?: string;
  /** Why the app does not know what supplies it. */ gap?: string; note?: string;
}
export type LinkSource = "design" | "layout";
/** `normal`: the way the supply takes in normal operation. The others are possible after switching: `off` is the switch that is open now. */
export interface ConnLink { from: string; to: string; by: string; normal: boolean; off?: string; src: LinkSource }
export interface Connections { nodes: Map<string, ConnNode>; up: Map<string, ConnLink[]>; down: Map<string, ConnLink[]> }

const MISSING = "Not known: neither the load lists nor the layout app say what supplies it";
const kwText = (f: { kw?: number; amps?: number }) => (f.kw ? `${f.kw} kW` : f.amps ? `${Math.round(f.amps)} A` : "");
const join = (...x: (string | undefined)[]) => x.filter(Boolean).join(" · ");
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function connectionsOf(ecr: Ecr, s: EcrSummary): Connections {
  const nodes = new Map<string, ConnNode>(), up = new Map<string, ConnLink[]>(), down = new Map<string, ConnLink[]>();
  const put = (n: ConnNode) => { nodes.set(n.id, n); };
  const link = (l: ConnLink) => {
    if (!nodes.has(l.from) || !nodes.has(l.to)) return;
    for (const [m, k] of [[up, l.to], [down, l.from]] as const) { const have = m.get(k); if (have) have.push(l); else m.set(k, [l]); }
  };
  const pmcc = (id?: string) => ecr.pmccs.find((p) => p.id === id)?.tag ?? "";
  const layout = ecr.shared?.items ?? [], used = new Set<string>();

  // PMCC: a transformer and an incomer for each bus; the couplers between the buses of a set are normally open.
  for (const p of ecr.pmccs) {
    const t = s.trafos.filter((x) => x.pmcc === p.id && x.ratingKva !== undefined);
    put({ id: `p|${p.id}`, kind: "board", name: p.tag, sub: t.length ? `PMCC, ${t.length} bus${t.length > 1 ? "es" : ""}` : "PMCC", place: "", duty: "", panel: p.id, gap: t.length ? undefined : !p.list ? "It has no load list, so the app has no buses for it" : s.pmccs.find((x) => x.id === p.id)?.error ?? "Its load list gives no transformer design" });
    const free = layout.filter((l) => l.kind === "transformers" && same(l.feeds, p.tag) && !Object.values(ecr.trafos).some((d) => d.tag && same(d.tag, l.tag))).map((l) => l.tag);
    for (const x of t) {
      const tag = ecr.trafos[x.key]?.tag?.trim(), at = busId(p.id, x.voltageV, x.bus), own = tag ? layout.find((l) => l.kind === "transformers" && same(l.tag, tag)) : undefined;
      if (own) used.add(own.tag);
      put({ id: `t|${x.key}`, kind: "trafo", name: tag || `Transformer ${x.bus}`, sub: `${x.ratingKva!.toLocaleString("en-US")} kVA`, place: `${p.tag} ${x.bus}`, duty: "", panel: p.id, gap: MISSING,
        note: own && own.feeds && !same(own.feeds, p.tag) ? `The layout app says that ${own.tag} feeds ${own.feeds}, not ${p.tag}.` : !tag && free.length ? `It has no tag yet. The layout app has ${free.join(", ")} for ${p.tag}: choose the tag on the ECR page.` : undefined });
      put({ id: at, kind: "bus", name: `${p.tag} bus ${x.bus}`, sub: `${x.voltageV} V`, place: p.tag, duty: "", panel: p.id });
      const acb = s.feeders.find((f) => f.panel === p.id && f.id === `@in|${x.voltageV}|${x.bus}`);
      link({ from: `t|${x.key}`, to: at, by: `Incomer ${acb?.breaker ?? ""}`.trim(), normal: true, src: "design" });
    }
  }
  const couplers = s.feeders.filter((f) => f.to);
  for (const c of couplers) for (const [a, b] of [[c.at, c.to!], [c.to!, c.at]]) link({ from: a, to: b, by: `${c.load} ${c.breaker}`, normal: false, off: c.load, src: "design" });

  // IMCC: Incomer 1 carries it; Incomer 2 is ON up to the open bus coupler.
  const rowOf = (panel: string, id: string) => s.feeders.find((f) => f.panel === panel && f.id === id)?.breaker ?? "";
  for (const i of s.imccs) {
    const at = imccId(i.panel, i.index), n = s.feeders.filter((f) => f.at === at && f.duty === "Working").length;
    put({ id: at, kind: "imcc", name: `${i.tag} bus`, sub: `${n} working load${n === 1 ? "" : "s"}`, place: i.tag, duty: "", panel: i.panel });
    i.feeds.forEach((f, k) => {
      const inc = `n|${i.panel}|${i.index}|${k + 1}`, bus = f.bus && f.pmcc ? busId(f.pmcc, f.voltageV!, f.bus) : undefined;
      put({ id: inc, kind: "incomer", name: `${i.tag} Incomer ${k + 1}`, sub: `${rowOf(i.panel, `@in|${i.index}|${k + 1}`)} · ON`, place: i.tag, duty: "", panel: i.panel, gap: bus && nodes.has(bus) ? undefined : `It is not an outgoing of a PMCC: ${f.missing ?? "the bus is not in the design"}` });
      if (bus) link({ from: bus, to: inc, by: rowOf(f.pmcc!, `@out|${i.panel}|${i.index}|${k + 1}`) || "Outgoing of the PMCC", normal: true, src: "design" });
      const acb = `Incomer ${k + 1} ${rowOf(i.panel, `@in|${i.index}|${k + 1}`)}`;
      link(k ? { from: inc, to: at, by: `${acb} (ON) + bus coupler ${rowOf(i.panel, `@bc|${i.index}`)}`, normal: false, off: `${i.tag} bus coupler`, src: "design" } : { from: inc, to: at, by: acb, normal: true, src: "design" });
    });
  }

  // Loads. Without a tag, or with one used twice, the description and its place in the list tell them apart.
  const seen = new Map<string, number>();
  const loadId = (f: FeederRow) => { if (f.id) return `f|${f.panel}|${f.id}`; const k = `f|${f.panel}|~${f.tag}|${f.load}`, n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return n > 1 ? `${k}|${n}` : k; };
  for (const f of s.feeders) {
    if (f.id.startsWith("@")) continue;
    const id = loadId(f), at = nodes.get(f.at);
    put({ id, kind: "load", name: f.tag ? `${f.tag} ${f.load}` : f.load, sub: join(kwText(f), f.starter), place: at?.name ?? f.place, duty: f.duty, panel: f.panel });
    link({ from: f.at, to: id, by: f.breaker, normal: true, src: "design" });
  }
  for (const o of s.off) put({ id: `o|${o.panel}|${o.row}`, kind: "off", name: join(o.tag, o.load) || `Row ${o.row}`, sub: join(kwText(o), o.voltageV ? `${o.voltageV} V` : ""), place: `${ecr.pmccs.find((p) => p.id === o.panel)?.tag ?? ecr.imccs.find((p) => p.id === o.panel)?.tag ?? ""}, row ${o.row}`, duty: o.duty, panel: o.panel, gap: o.why });

  // The layout app: its panels, and which board a transformer feeds.
  const mine = new Set([...ecr.pmccs.map((p) => p.tag), ...s.imccs.map((i) => i.tag)].map((t) => t.trim().toLowerCase()));
  for (const l of layout) {
    if (!l.tag || (l.kind === "transformers" && used.has(l.tag)) || (isLvPanel(l) && mine.has(l.tag.trim().toLowerCase()))) continue;
    put({ id: `l|${l.tag}`, kind: l.kind === "transformers" ? "trafo" : "panel", name: l.tag, sub: l.type, place: l.service || "Layout app", duty: "", gap: MISSING });
  }
  for (const l of layout) if (l.kind === "transformers" && l.feeds && !used.has(l.tag)) {
    const board = ecr.pmccs.find((p) => same(p.tag, l.feeds)), to = board ? `p|${board.id}` : [...nodes.keys()].find((k) => k.startsWith("l|") && same(k.slice(2), l.feeds)), n = nodes.get(`l|${l.tag}`);
    if (to && nodes.get(to)!.kind !== "trafo") link({ from: `l|${l.tag}`, to, by: "Not known", normal: true, src: "layout" });
    else if (n) n.note = `The layout app says that it feeds ${l.feeds}, which is not in this ECR.`;
    if (n && board) n.note = `The layout app says that it feeds ${board.tag}, but not which bus: choose its tag at a transformer of ${board.tag} on the ECR page.`;
  }
  for (const n of nodes.values()) if (n.gap === MISSING && up.get(n.id)?.some((l) => l.normal)) n.gap = undefined;
  return { nodes, up, down };
}

const ups = (c: Connections, id: string, normal: boolean) => (c.up.get(id) ?? []).filter((l) => l.normal === normal);
/** The buses of a PMCC; any other item stands for itself. */
export const partsOf = (c: Connections, id: string): string[] => {
  if (c.nodes.get(id)?.kind !== "board") return [id];
  const buses = [...c.nodes.values()].filter((n) => n.kind === "bus" && n.panel === c.nodes.get(id)!.panel).map((n) => n.id);
  return buses.length ? buses : [id];
};

/** The normal way from the first known source down to the item, top first. */
export function pathTo(c: Connections, id: string): ConnLink[] {
  const out: ConnLink[] = [], seen = new Set([id]);
  for (let at = id; ;) { const l = ups(c, at, true)[0]; if (!l || seen.has(l.from)) return out; out.unshift(l); seen.add(l.from); at = l.from; }
}
export interface OtherSupply { /** The item on the normal way that it reaches. */ to: string; link: ConnLink; /** The way to it, top first, with `link` as the last. */ path: ConnLink[] }
/** Supplies that are possible after closing one open switch, for the item and everything above it. */
export function otherSupplies(c: Connections, id: string): OtherSupply[] {
  const own = [...pathTo(c, id).map((l) => l.from), id];
  return own.flatMap((n) => ups(c, n, false).filter((l) => !pathTo(c, l.from).some((x) => x.from === n)).map((link) => ({ to: n, link, path: [...pathTo(c, link.from), link] })));
}

export interface DownRow { node: ConnNode; link: ConnLink; level: number }
/** Everything the item supplies, in the order of the network. Other supplies that it can give are listed but not followed. */
export function supplies(c: Connections, id: string): DownRow[] {
  const out: DownRow[] = [], seen = new Set<string>();
  const walk = (at: string, level: number) => {
    if (seen.has(at)) return;
    seen.add(at);
    for (const link of c.down.get(at) ?? []) { out.push({ node: c.nodes.get(link.to)!, link, level }); if (link.normal) walk(link.to, level + 1); }
  };
  const parts = partsOf(c, id);
  if (parts[0] === id) walk(id, 0);
  else for (const p of parts) { out.push({ node: c.nodes.get(p)!, link: ups(c, p, true)[0], level: 0 }); walk(p, 1); }
  return out;
}

export interface OffRow { node: ConnNode; /** What can supply it instead; empty: it stays without supply. */ ways: string[]; /** Working loads below an IMCC that is listed as one line. */ loads: number }
export interface OffResult { lost: OffRow[]; /** Items that keep their supply but lose their other one. */ spare: ConnNode[]; /** Working loads. */ working: number; stay: number }
/** What loses its supply when the item is out of service: the item itself stays dead, so what hangs on it directly has no other way. */
export function ifOff(c: Connections, id: string): OffResult {
  const dead = new Set(partsOf(c, id)), lost = new Map<string, string[]>(), order: string[] = [];
  for (const d of dead) { order.push(d); lost.set(d, []); }
  // First everything below, then the ways back: another supply counts only when it comes from an item that keeps its supply.
  for (let i = 0; i < order.length; i++) for (const l of c.down.get(order[i]) ?? []) if (l.normal && !lost.has(l.to)) { lost.set(l.to, []); order.push(l.to); }
  const from = (x: string) => { const n = c.nodes.get(x)!, bus = n.kind === "incomer" ? ups(c, x, true)[0]?.from : undefined; return bus ? `${n.name}, ${c.nodes.get(bus)!.name}` : n.name; };
  for (const n of order) {
    if (dead.has(n)) continue;
    const ways = ups(c, n, false).filter((l) => !lost.has(l.from)).map((l) => `${l.off}: from ${from(l.from)}`), above = ups(c, n, true)[0]?.from;
    for (const l of ups(c, n, true)) if (!lost.has(l.from)) ways.push(`${c.nodes.get(l.from)!.name} feeds it too`);
    if (above && lost.get(above)?.length) ways.push(`with ${c.nodes.get(above)!.name}`);
    lost.set(n, ways);
  }
  const working = (at: string) => (c.down.get(at) ?? []).filter((l) => l.normal && c.nodes.get(l.to)!.duty === "Working").length;
  const folded = new Set(order.filter((n) => c.nodes.get(n)!.kind === "imcc" && !dead.has(n)));
  const rows: OffRow[] = [];
  let all = 0, stay = 0;
  for (const n of order) {
    const node = c.nodes.get(n)!, ways = lost.get(n)!;
    if (node.kind === "load" && node.duty === "Working") { all++; if (!ways.length) stay++; }
    if ((dead.has(n) && node.kind !== "load") || node.kind === "incomer") continue; // an incomer is told by its IMCC
    if (node.kind === "load" && folded.has(ups(c, n, true)[0]?.from)) continue;
    rows.push({ node, ways, loads: folded.has(n) ? working(n) : 0 });
  }
  const spare = [...new Set(order.flatMap((n) => (c.down.get(n) ?? []).filter((l) => !l.normal && !lost.has(l.to)).map((l) => l.to)))].map((n) => c.nodes.get(n)!);
  return { lost: rows, spare, working: all, stay };
}

export interface UpRow { link?: ConnLink; to: ConnNode; /** The way starts here: why nothing is known above. */ gap?: string; other: boolean }
/** The supply of an item line by line: the normal way (for a PMCC: of each bus), then the other supplies. */
export function suppliedBy(c: Connections, id: string): UpRow[] {
  const rows: UpRow[] = [], add = (path: ConnLink[], start: string, other: boolean) => {
    const top = c.nodes.get(path[0]?.from ?? start)!;
    if (top.gap) rows.push({ to: top, gap: top.gap, other });
    for (const link of path) rows.push({ link, to: c.nodes.get(link.to)!, other });
  };
  const parts = partsOf(c, id);
  if (parts[0] !== id) for (const l of ups(c, id, true)) rows.push({ link: l, to: c.nodes.get(id)!, other: false });
  for (const p of parts) add(pathTo(c, p), p, false);
  for (const p of parts) for (const o of otherSupplies(c, p)) if (parts.length === 1) add(o.path, o.link.from, true); else rows.push({ link: o.link, to: c.nodes.get(o.to)!, other: true });
  return rows;
}
