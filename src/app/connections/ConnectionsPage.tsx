"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { connectionsOf, ifOff, partsOf, suppliedBy, supplies, type ConnNode, type Connections, type NodeKind } from "@/core";
import { presetTab, Tabs, useTab } from "../chrome";
import { download, fileBase } from "../projects/files";
import { here, open, usePlant } from "../projects/store";
import { useSummaries } from "../projects/useSummary";
import PathView from "./PathView";

const LINE = "1px solid #c9c9c9";
const th: CSSProperties = { border: LINE, background: "#FBDDB5", color: "#222", padding: "2px 6px", position: "sticky", top: 0 };
const td: CSSProperties = { border: LINE, padding: "2px 6px", textAlign: "center" };
const left: CSSProperties = { ...td, textAlign: "left" };
const GROUPS: { title: string; kinds: NodeKind[] }[] = [
  { title: "⚡ Transformers", kinds: ["trafo"] }, { title: "🔌 PMCC and buses", kinds: ["board", "bus"] }, { title: "🧩 IMCC and incomers", kinds: ["imcc", "incomer"] },
  { title: "⚙️ Loads", kinds: ["load"] }, { title: "⚠ Loads on no bus", kinds: ["off"] }, { title: "🏗️ Panels of the layout app", kinds: ["panel"] },
];
const SHOWN = 150;
type View = "up" | "down" | "off";
/** The item chosen last, by ECR, while the app is open. */
const last = new Map<string, string>();

/** What supplies an item, what it supplies, and what stands still when it is switched off. */
export default function ConnectionsPage() {
  const st = usePlant(), { project, ecr } = here(st), router = useRouter();
  const list = useMemo(() => (ecr ? [ecr] : []), [ecr]), s = useSummaries(list)(ecr?.id ?? "");
  const c = useMemo(() => (ecr && s ? connectionsOf(ecr, s) : null), [ecr, s]);
  const [picked, setPicked] = useState(""), [find, setFind] = useState(""), [view, setView] = useTab<View>("connections", ["up", "down", "off"], "up"), [more, setMore] = useState<string[]>([]);
  const wanted = useDeferredValue(find.trim().toLowerCase());
  const groups = useMemo(() => {
    const words = wanted.split(/\s+/).filter(Boolean), all = [...(c?.nodes.values() ?? [])].filter((n) => { const t = `${n.name} ${n.sub} ${n.place} ${n.duty}`.toLowerCase(); return words.every((w) => t.includes(w)); });
    return GROUPS.map((g) => ({ ...g, items: all.filter((n) => g.kinds.includes(n.kind)) })).filter((g) => g.items.length);
  }, [c, wanted]);
  const items = useRef<HTMLDivElement>(null);
  useEffect(() => { items.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" }); }, [picked]);
  if (!st.ready) return <p>Opening…</p>;
  if (!project || !ecr) return <p>No ECR is open. <Link href="/">Choose one on the Projects page</Link>, or add a project there.</p>;
  if (!c) return <p>Working out the design…</p>;
  if (!c.nodes.size) return <p>{ecr.name} has no PMCC, IMCC or layout yet. <Link href="/ecr">Add a load list on the ECR page</Link>.</p>;
  const chosen = [picked, last.get(ecr.id) ?? ""].find((x) => c.nodes.has(x)) ?? [...c.nodes.values()].find((n) => n.kind === "imcc" || n.kind === "bus")?.id ?? [...c.nodes.keys()][0], node = c.nodes.get(chosen)!;
  const pick = (id: string) => { last.set(ecr.id, id); setPicked(id); };
  const kind = ecr.pmccs.some((p) => p.id === node.panel) ? "pmcc" : "imcc";
  const go = (href: string) => { if (href === "/load-list") presetTab("load-list", kind); if (st.at) open({ ...st.at, [kind]: node.panel }); router.push(href); };
  const excel = async () => { const { connectionsWorkbookBuffer } = await import("@/core/connections-workbook"); download(await connectionsWorkbookBuffer(project.name, ecr.name, c, chosen), `Connections_${fileBase(ecr.name)}_${fileBase(node.name).slice(0, 60)}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); };
  const height = "max(300px, calc(100dvh - var(--top, 34px) - 22px))";
  return (
    <div className="cn" style={{ fontSize: 13, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-start" }}>
      <style>{".cn button{white-space:nowrap}.cn-list button{display:block;width:100%;text-align:left;border:none;border-left:3px solid transparent;border-radius:4px;background:none;padding:2px 7px;font-size:12.5px;overflow:hidden;text-overflow:ellipsis}.cn-list button:hover{background:#eef4fb}.cn-list button[aria-current=true]{background:#DDEBFA;border-left-color:#2A66B0;font-weight:700}.cn-pick{border:none;background:none;padding:0;font:inherit;color:#2A66B0;text-decoration:underline;text-align:left;white-space:normal!important}"}</style>
      <h1 style={{ position: "absolute", width: 1, height: 1, margin: 0, overflow: "hidden", clipPath: "inset(50%)" }}>Connections</h1>
      <nav aria-label="Items" className="cn-list" style={{ flex: "0 0 245px", minWidth: 0, boxSizing: "border-box", height, display: "flex", flexDirection: "column", border: "1px solid #ddd", borderRadius: 8, background: "#fff", padding: 5 }}>
        <input type="search" aria-label="Find an item" value={find} onChange={(e) => setFind(e.target.value)} placeholder="🔍 Find tag, name, place or kW" style={{ width: "100%", boxSizing: "border-box", padding: "3px 8px", background: "#FFFBE6", marginBottom: 4 }} />
        <div ref={items} style={{ overflowY: "auto", flex: 1 }}>
          {groups.map((g) => { const all = more.includes(g.title), items = all ? g.items : g.items.slice(0, SHOWN); return (
            <div key={g.title}><div style={{ fontSize: 11.5, color: "#666", padding: "5px 4px 1px", fontWeight: 700 }}>{g.title} ({g.items.length})</div>
              {items.map((n) => <button key={n.id} type="button" aria-current={n.id === chosen} onClick={() => pick(n.id)} title={[n.name, n.sub, n.place, n.duty].filter(Boolean).join(" · ")}>{n.name}{(n.kind === "load" || n.kind === "off") && <small style={{ color: "#777", fontWeight: 400 }}> · {[n.place.replace(/ bus$/, ""), n.duty !== "Working" && n.duty].filter(Boolean).join(" · ")}</small>}</button>)}
              {g.items.length > items.length && <button type="button" onClick={() => setMore([...more, g.title])} style={{ color: "#2A66B0" }}>Show all {g.items.length}</button>}
            </div>); })}
          {!groups.length && <p style={{ color: "#666", padding: 4 }}>Nothing found.</p>}
        </div>
      </nav>
      <section aria-label="Trace" style={{ flex: "999 1 480px", minWidth: 0 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 4 }}>
          <b data-chosen style={{ fontSize: 15 }}>{node.name}</b><span style={{ color: "#666" }}>{[node.sub, node.place, node.duty].filter(Boolean).join(" · ")}</span><span style={{ flex: 1 }} />
          {node.panel && <><button type="button" onClick={() => go("/load-list")} style={{ background: "#FFF1CC" }}>🧾 Load list</button>{kind === "pmcc" && <button type="button" onClick={() => go("/sld")} style={{ background: "#EBE3F8" }}>📐 SLD</button>}</>}
          <button type="button" onClick={() => void excel()} title="This item, and all connections of the ECR" style={{ background: "#DDEBFA" }}>⬇ Excel</button>
        </div>
        {node.note && <p style={{ background: "#FFF1CC", color: "#222", borderRadius: 6, padding: "3px 10px", margin: "0 0 5px" }}>{node.note} {/ECR page/.test(node.note) && <Link href="/ecr">Open the ECR page</Link>}</p>}
        <Tabs tabs={[{ key: "up", label: "⬆ Supplied by" }, { key: "down", label: "⬇ Supplies" }, { key: "off", label: "⛔ If switched off" }]} value={view} onChange={setView} />
        {view === "up" ? <Up c={c} id={chosen} pick={pick} /> : view === "down" ? <Down c={c} id={chosen} pick={pick} /> : <Off c={c} id={chosen} pick={pick} />}
        <p style={{ color: "#666", margin: "5px 0 0" }}>Connections only, from the load lists, the design and the layout app. Nothing is calculated here, also not whether another supply can carry the load.</p>
      </section>
    </div>
  );
}

interface P { c: Connections; id: string; pick: (id: string) => void }
const Name = ({ n, pick }: { n: ConnNode; pick: P["pick"] }) => <button type="button" className="cn-pick" onClick={() => pick(n.id)}>{n.name}</button>;
const table: CSSProperties = { borderCollapse: "collapse", width: "100%" };
const Head = ({ t }: { t: string[] }) => <thead><tr>{t.map((x) => <th key={x} style={th}>{x}</th>)}</tr></thead>;
const open_ = (off?: string) => <span style={{ background: "#FFF1CC", color: "#222", borderRadius: 5, padding: "0 6px" }}>open now: {off}</span>;

function Up({ c, id, pick }: P) {
  const rows = suppliedBy(c, id), first = rows.findIndex((r) => r.other);
  return <>
    {partsOf(c, id).length === 1 && c.nodes.get(id)!.kind !== "off" && <PathView c={c} id={id} onPick={pick} />}
    {rows.length === 0 ? <p>Nothing is known about its supply.</p> : <div style={{ overflowX: "auto", marginTop: 6 }}><table data-up style={table}><Head t={["From", "To", "Switched by", "State", "Known from"]} />
      <tbody>{rows.flatMap((r, i) => [
        ...(i === first ? [<tr key="other"><td colSpan={5} style={{ ...left, background: "#FFF6E5", color: "#8a5200", fontWeight: 700 }}>Other supplies</td></tr>] : []),
        r.link ? <tr key={i}><td style={left}><Name n={c.nodes.get(r.link.from)!} pick={pick} /></td><td style={left}><Name n={r.to} pick={pick} /></td><td style={td}>{r.link.by}</td><td style={td}>{r.link.normal ? "closed" : open_(r.link.off)}</td><td style={{ ...td, background: r.link.src === "layout" ? "#DCEAFB" : "#EDEDEA", color: "#222" }}>{r.link.src === "layout" ? "Layout app" : "Design"}</td></tr>
          : <tr key={i}><td style={{ ...left, color: "#8a5200" }}>{r.gap}</td><td style={left}><Name n={r.to} pick={pick} /></td><td style={td} /><td style={td} /><td style={{ ...td, background: "#FFE5B4", color: "#222" }}>missing</td></tr>,
      ])}</tbody></table></div>}
  </>;
}
function Down({ c, id, pick }: P) {
  const rows = supplies(c, id);
  if (!rows.length) return <p data-none>It supplies nothing that the app knows of.</p>;
  return <div style={{ overflowX: "auto" }}><table data-down style={table}><Head t={["Item", "Data", "Duty", "Switched by", "State"]} />
    <tbody>{rows.map((r, i) => <tr key={i}><td style={{ ...left, paddingLeft: 6 + r.level * 18 }}><Name n={r.node} pick={pick} /></td><td style={td}>{r.node.sub}</td><td style={td}>{r.node.duty}</td><td style={td}>{r.link.by}</td><td style={td}>{r.link.normal ? "closed" : open_(r.link.off)}</td></tr>)}</tbody></table></div>;
}
function Off({ c, id, pick }: P) {
  const r = ifOff(c, id);
  return <>
    <p data-off style={{ margin: "0 0 5px" }}><b>{r.working}</b> working load{r.working === 1 ? "" : "s"} lose{r.working === 1 ? "s" : ""} the normal supply; <b>{r.stay}</b> of them {r.stay === 1 ? "has" : "have"} no other connection.</p>
    {r.lost.length > 0 && <div style={{ overflowX: "auto" }}><table data-lost style={table}><Head t={["Loses its supply", "Data", "Duty", "Other connection: close"]} />
      <tbody>{r.lost.map((x) => <tr key={x.node.id}><td style={left}><Name n={x.node} pick={pick} /></td><td style={td}>{x.node.sub}</td><td style={td}>{x.node.duty}</td><td style={{ ...left, background: x.ways.length ? "#C6EFCE" : "#FFC7CE", color: "#222" }}>{x.ways.join("; or ") || "none"}</td></tr>)}</tbody></table></div>}
    {r.spare.length > 0 && <p style={{ margin: "6px 0 0" }}>Keep{r.spare.length === 1 ? "s" : ""} the normal supply, but not the other one: {r.spare.map((n, i) => <span key={n.id}>{i ? ", " : ""}<Name n={n} pick={pick} /></span>)}</p>}
  </>;
}
