"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { classifyFile, copyEcr, feedKey, fmtInt, fmtPct, newImcc, newKey, newPmcc, nextTag, putPanel, takePanel, type Ecr, type ListKind, type PanelList, type TrafoData } from "@/core";
import { presetTab } from "../chrome";
import { publishTab } from "../keep";
import SheetGrid, { type GridColumn, type GridEdit } from "../grid/SheetGrid";
import Ask, { type Question } from "../projects/Ask";
import { download, fileBase } from "../projects/files";
import { More, Status } from "../projects/look";
import { edit, editEcr, here, open, refresh, usePlant } from "../projects/store";
import { useSummaries } from "../projects/useSummary";
import { readListFile } from "../readList";
import SupplyOverview from "./SupplyOverview";

const LINE = "1px solid #c9c9c9";
const th: CSSProperties = { border: LINE, background: "#FBDDB5", color: "#222", padding: "2px 6px" };
const td: CSSProperties = { border: LINE, padding: "2px 6px", textAlign: "center" };
const left: CSSProperties = { ...td, textAlign: "left" };
const good = (ok: boolean): CSSProperties => ({ ...td, background: ok ? "#C6EFCE" : "#FFC7CE", color: "#222" });
const FIELDS = ["tag", "ratio", "vector", "impedance", "make", "remarks"] as const;

/** One ECR: its PMCCs, IMCCs, which PMCC feeds which IMCC, and its transformers. */
export default function EcrPage() {
  const st = usePlant(), { project, ecr } = here(st), router = useRouter();
  const list = useMemo(() => (ecr ? [ecr] : []), [ecr]);
  const s = useSummaries(list)(ecr?.id ?? "");
  const [ask, setAsk] = useState<Question | null>(null);
  const [note, setNote] = useState<{ kind: ListKind; text: string } | null>(null);
  const cols = useMemo(() => columns((ecr?.shared?.trafos ?? []).map((t) => ({ value: t.tag, label: [...new Set([t.tag, t.type, t.rating, t.feeds && `feeds ${t.feeds}`])].filter(Boolean).join(" · ") }))), [ecr?.shared]);
  const undo = useRef<{ past: Ecr["trafos"][]; future: Ecr["trafos"][] }>({ past: [], future: [] });
  if (!st.ready) return <p>Opening…</p>;
  if (!project || !ecr || !st.at) return <p>No ECR is open. <Link href="/">Choose one on the Projects page</Link>, or add a project there.</p>;
  const at = st.at;
  const change = (f: (e: Ecr) => Ecr) => editEcr(project.id, ecr.id, f);
  const go = (panel: { pmcc?: string; imcc?: string }, href: string) => { if (href === "/load-list") presetTab("load-list", panel.imcc ? "imcc" : "pmcc"); open({ ...at, ...panel }); router.push(href); };

  const addPanel = (kind: ListKind, l: PanelList | null, show: boolean) => {
    const id = newKey(kind === "pmcc" ? "p" : "i"); // once: the change is applied here and to the stored version
    change((e) => { const q = { ...(kind === "pmcc" ? newPmcc(e, l) : newImcc(e, l)), id }; return kind === "pmcc" ? { ...e, pmccs: [...e.pmccs, q as ReturnType<typeof newPmcc>] } : { ...e, imccs: [...e.imccs, q as ReturnType<typeof newImcc>] }; });
    if (show) go({ [kind]: id }, "/load-list"); else refresh();
  };
  const addFiles = async (kind: ListKind, files: File[]) => {
    setNote(null);
    const said: string[] = [];
    for (const f of files) {
      const name = classifyFile(f.name);
      if (!/\.xlsx$/i.test(f.name)) { said.push(`"${f.name}" is not an Excel .xlsx file.`); continue; }
      if (name && name.toLowerCase() !== kind && !window.confirm(`By its name "${f.name}" is a ${name} load list.\n\nAdd it as ${kind.toUpperCase()}?`)) continue;
      try { const r = await readListFile(f, kind); if (r.error) said.push(`"${f.name}" was not added. ${r.error}`); else addPanel(kind, { fileName: f.name, sheet: r.sheet }, false); } catch (e) { said.push(`"${f.name}" could not be read: ${(e as Error).message}`); }
    }
    if (said.length) setNote({ kind, text: said.join(" ") });
  };
  const copyThis = () => { const names = project.ecrs.map((e) => e.name), c = copyEcr(ecr, nextTag(`${ecr.name} copy`, names)); edit(project.id, (p) => ({ ...p, ecrs: [...p.ecrs, c] })); open({ project: project.id, ecr: c.id }); };
  const targets = st.projects.filter((p) => !p.practice === !project.practice).flatMap((p) => p.ecrs.map((e) => ({ value: `${p.id}/${e.id}`, label: `${p.name} › ${e.name}` })));
  const menu = (kind: ListKind, id: string, tag: string): [string, () => void][] => {
    const key = kind === "pmcc" ? "pmccs" : "imccs";
    const feeds = kind === "pmcc" ? s?.imccs.filter((i) => i.feeds.some((f) => f.pmcc === id)).map((i) => i.tag) ?? [] : [];
    const warn = feeds.length ? ` It feeds ${feeds.join(", ")}: those incomers go to the first PMCC that is left.` : "";
    const send = (to: string, move: boolean) => { const [p, e] = to.split("/"), copy = newKey(kind === "pmcc" ? "p" : "i"); editEcr(p, e, (x) => putPanel(ecr, id, x, copy)); if (move) { change((x) => takePanel(x, id)); } refresh(); };
    const others = targets.filter((t) => t.value !== `${project.id}/${ecr.id}`);
    return [
      ["Rename…", () => setAsk({ title: `Rename ${tag}`, label: "Name", value: tag, ok: "Rename", check: (v) => (v.toLowerCase() !== tag.toLowerCase() && ecr[key].some((x) => x.tag.toLowerCase() === v.toLowerCase()) ? "This name is in use in this ECR." : undefined), run: (v) => change((e) => ({ ...e, [key]: (e[key] as { id: string }[]).map((x) => (x.id === id ? { ...x, tag: v } : x)) })) })],
      ["Copy to…", () => setAsk({ title: `Copy ${tag}`, label: "To ECR", value: `${project.id}/${ecr.id}`, choices: targets, ok: "Copy", run: (v) => send(v, false) })],
      ...(others.length ? [["Move to…", () => setAsk({ title: `Move ${tag}`, label: "To ECR", value: others[0].value, choices: others, note: warn.trim() || undefined, ok: "Move", run: (v) => send(v, true) })] as [string, () => void]] : []),
      ["Delete…", () => { if (window.confirm(`Delete ${tag} with its load list?${warn}\n\nThis cannot be undone.`)) { change((e) => takePanel(e, id)); refresh(); } }],
    ];
  };
  const feed = (panel: string, index: number, n: 0 | 1, id: string) => change((e) => { const k = feedKey(panel, index), v: [string?, string?] = [...(e.feeds[k] ?? [undefined, undefined])]; v[n] = id; return { ...e, feeds: { ...e.feeds, [k]: v } }; });

  /* transformers: a sheet, as everywhere the user fills in a table */
  const rows = s?.trafos ?? [];
  const lines = rows.map((t, i) => ({ row: i + 1, cells: { pmcc: ecr.pmccs.find((p) => p.id === t.pmcc)?.tag ?? "", bus: t.bus, ...ecr.trafos[t.key], kva: t.ratingKva ? fmtInt(t.ratingKva) : "not in the design", volt: String(t.voltageV), load: t.kva === undefined ? "" : fmtInt(t.kva), pct: t.loadingPct === undefined ? "" : `${fmtPct(t.loadingPct)} %` } as Record<string, string>, muted: !t.ratingKva }));
  const setTrafos = (f: (t: Ecr["trafos"]) => Ecr["trafos"]) => change((e) => ({ ...e, trafos: f(e.trafos) }));
  const onEdit = (edits: GridEdit[]) => {
    const mine = edits.filter((x) => rows[x.row - 1] && (FIELDS as readonly string[]).includes(x.id));
    if (!mine.length) return;
    undo.current = { past: [...undo.current.past.slice(-50), ecr.trafos], future: [] };
    setTrafos((t) => { const n = { ...t }; for (const x of mine) { const k = rows[x.row - 1].key, d: TrafoData = { ...n[k], [x.id]: x.value.slice(0, 200) }; if (Object.values(d).some(Boolean)) n[k] = d; else delete n[k]; } return n; });
  };
  const back = (from: "past" | "future", to: "past" | "future") => { const u = undo.current, v = u[from].at(-1); if (!v) return; undo.current = { ...u, [from]: u[from].slice(0, -1), [to]: [...u[to], ecr.trafos] }; setTrafos(() => v); };
  const report = async () => { if (!s) return; const { ecrWorkbookBuffer } = await import("@/core/ecr-workbook"); download(await ecrWorkbookBuffer(project.name, ecr, s), `ECR_${fileBase(project.name)}_${fileBase(ecr.name)}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); };

  const kpi = (label: string, value: ReactNode) => <div style={{ border: "1px solid #ddd", borderRadius: 8, padding: "2px 10px", background: "#fff", color: "#222" }}><small style={{ color: "#666", display: "block" }}>{label}</small><b style={{ fontSize: 17 }}>{value}</b></div>;
  const link = (text: string, run: () => void) => <button type="button" onClick={run} style={{ border: "none", background: "none", color: "#2A66B0", textDecoration: "underline", padding: "0 3px", font: "inherit" }}>{text}</button>;
  const total = [...(s?.pmccs ?? []).flatMap((p) => p.groups).reduce((m, g) => m.set(g.ratingKva, (m.get(g.ratingKva) ?? 0) + g.count), new Map<number, number>())].map(([k, c]) => `${c} × ${fmtInt(k)}`).join(" + ");
  return (
    <div style={{ fontSize: 13 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 6 }}>
        <h1 style={{ margin: 0, fontSize: 19 }}>🏢 {ecr.name}</h1><span style={{ color: "#666" }}>{project.name}{ecr.shared?.department ? ` · ${ecr.shared.department}` : ""}</span><Status s={s} /><span style={{ flex: 1 }} />
        <button type="button" onClick={() => addPanel("pmcc", null, true)} style={{ background: "#D5EFDD" }}>+ PMCC</button>
        <button type="button" onClick={() => addPanel("imcc", null, true)} style={{ background: "#D5EFDD" }}>+ IMCC list</button>
        {!project.practice && <button type="button" onClick={copyThis} title="A copy with all its panels, in the same project" style={{ background: "#DDEBFA" }}>⧉ Copy ECR</button>}
        <button type="button" onClick={() => void report()} disabled={!s || s.status === "empty"} style={{ background: "#DDEBFA" }}>⬇ ECR report (Excel)</button>
      </div>
      {project.practice && <p style={{ background: "#FFF1C9", color: "#222", padding: "3px 10px", borderRadius: 6, margin: "0 0 6px" }}>🎓 Practice project with the sample files. Nothing here is counted in your projects. {!ecr.pmccs.length && !ecr.imccs.length && "Click “Use sample files” in the sidebar to fill it."}</p>}
      {s && s.status !== "empty" && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 6 }}>
        {kpi("PMCC", ecr.pmccs.length)}{kpi("IMCC", s.imccs.length)}{kpi("Transformers (kVA)", total || "—")}{kpi("Load counted", `${fmtInt(s.kva)} kVA`)}{kpi("Highest set loading", s.worstPct === undefined ? "—" : `${fmtPct(s.worstPct)} %`)}{kpi("To check", s.checks.length)}
      </div>}

      <h2 style={{ fontSize: 15, margin: "10px 0 4px" }}>🔌 PMCC</h2>
      <Drop kind="pmcc" take={addFiles} note={note?.kind === "pmcc" ? note.text : ""}>
        {ecr.pmccs.length > 0 && <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead><tr>{["PMCC", "Load list", "Transformers", "Sets", "Load (kVA)", "Highest set loading", "Outgoings to IMCC", "Open", ""].map((h) => <th key={h} style={th} title={h === "Highest set loading" ? "Load of the set / its capacity within the loading limits" : undefined}>{h}</th>)}</tr></thead>
          <tbody>{ecr.pmccs.map((p) => { const x = s?.pmccs.find((y) => y.id === p.id); return (
            <tr key={p.id} data-panel={p.tag} style={at.pmcc === p.id ? { outline: "2px solid #8FB4DE", outlineOffset: -1 } : undefined}>
              <td style={left}><b>{p.tag}</b></td>
              <td style={left}>{p.list ? <>{p.list.fileName}{p.list.edited ? " (changed)" : ""}</> : link("no load list: add it", () => go({ pmcc: p.id }, "/load-list"))}</td>
              {x?.error ? <td style={{ ...left, color: "#b3261e" }} colSpan={5}>{x.error}</td> : <>
                <td style={td}>{x?.groups.map((g) => `${g.count} × ${fmtInt(g.ratingKva)}${x.groups.length > 1 || g.voltageV !== 433 ? ` (${g.voltageV} V)` : ""}`).join(" + ")}</td><td style={td}>{x?.sets || ""}</td><td style={td}>{x?.kva ? fmtInt(x.kva) : ""}</td>
                <td style={x?.worstPct === undefined ? td : good(x.fits)}>{x?.worstPct === undefined ? "" : `${fmtPct(x.worstPct)} %`}</td>
                <td style={td}>{x?.outgoings || ""}{x?.alternateKva ? <span title="IMCCs whose Incomer 2 is here and Incomer 1 on another PMCC. This load comes to this PMCC when the other one fails. It is not in its load.">{` (+${fmtInt(x.alternateKva)} kVA alternate)`}</span> : ""}</td></>}
              <td style={{ ...td, whiteSpace: "nowrap" }}>{link("Load list", () => go({ pmcc: p.id }, "/load-list"))}{link("Sizing", () => go({ pmcc: p.id }, "/transformers"))}{link("Breakers", () => go({ pmcc: p.id }, "/mcc-load-list"))}{link("SLD", () => go({ pmcc: p.id }, "/sld"))}{link("BOM", () => go({ pmcc: p.id }, "/bom"))}</td>
              <td style={td}><More name={p.tag} items={menu("pmcc", p.id, p.tag)} /></td>
            </tr>); })}</tbody>
        </table>}
      </Drop>

      <h2 style={{ fontSize: 15, margin: "10px 0 4px" }}>🧩 IMCC{!ecr.auto && <span style={{ fontSize: 12, fontWeight: 400, background: "#FFC7CE", marginLeft: 8, padding: "1px 8px", borderRadius: 6 }}>Automatic PMCC feeders is OFF: the incomers are not in the PMCCs</span>}</h2>
      <Drop kind="imcc" take={addFiles} note={note?.kind === "imcc" ? note.text : ""}>
        {ecr.imccs.length > 0 && <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead><tr>{["Load list", "IMCC", "Incomer ACB", "Working / design A", "Loading", "Incomer 1 from", "Incomer 2 from", "Open", ""].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{ecr.imccs.flatMap((p) => {
            const mine = s?.imccs.filter((i) => i.panel === p.id) ?? [], bad = s?.imccErrors.find((e) => e.panel === p.id)?.text, span = Math.max(1, mine.length);
            const first = <td style={left} rowSpan={span}><b>{p.tag}</b><br />{p.list ? <>{p.list.fileName}{p.list.edited ? " (changed)" : ""}</> : link("no load list: add it", () => go({ imcc: p.id }, "/load-list"))}</td>;
            const last = <><td style={{ ...td, whiteSpace: "nowrap" }} rowSpan={span}>{link("Load list", () => go({ imcc: p.id }, "/load-list"))}{link("Design", () => go({ imcc: p.id }, "/imcc"))}</td><td style={td} rowSpan={span}><More name={p.tag} items={menu("imcc", p.id, p.tag)} /></td></>;
            if (!mine.length) return [<tr key={p.id} data-panel={p.tag}>{first}<td style={{ ...left, color: bad ? "#b3261e" : "#666" }} colSpan={6}>{bad ?? (p.list && s ? "No IMCC: the list has no working load (W)." : "")}</td>{last}</tr>];
            return mine.map((i, n) => (
              <tr key={`${p.id}${i.index}`} data-imcc={i.tag}>{n === 0 && first}
                <td style={td}><b>{i.tag}</b>{i.issues > 0 && <span title="Notes on the IMCC page"> · {i.issues} note{i.issues === 1 ? "" : "s"}</span>}</td><td style={td}>{fmtInt(i.incomerA)} A</td><td style={td}>{fmtInt(i.workingA)} / {fmtInt(i.designA)}</td>
                <td style={i.loading === undefined ? td : good(i.loading <= i.limit + 1e-9)}>{i.loading === undefined ? "" : `${fmtPct(i.loading * 100)} % of ${fmtPct(i.limit * 100)} %`}</td>
                {i.feeds.map((f, k) => <td key={k} style={{ ...td, background: f.missing || i.sameBus ? "#FFE9B8" : undefined }} title={f.missing ?? (i.sameBus ? "Both incomers are on the same bus" : undefined)}>
                  {ecr.pmccs.length > 0 ? <select aria-label={`${i.tag} Incomer ${k + 1} from`} value={f.pmcc ?? ""} onChange={(e) => feed(p.id, i.index, k as 0 | 1, e.target.value)}>{ecr.pmccs.map((m) => <option key={m.id} value={m.id}>{m.tag}</option>)}</select> : null} {f.bus ? `bus ${f.bus}` : f.missing}</td>)}
                {n === 0 && last}
              </tr>));
          })}</tbody>
        </table>}
      </Drop>

      {s && ecr.pmccs.length > 0 && s.imccs.length > 0 && <section aria-label="Supply overview"><h2 style={{ fontSize: 15, margin: "10px 0 4px" }}>🔀 Supply overview</h2><SupplyOverview ecr={ecr} s={s} /></section>}

      {rows.length > 0 && <section aria-label="Transformers">
        <h2 style={{ fontSize: 15, margin: "10px 0 4px" }}>⚡ Transformers <small style={{ fontWeight: 400, color: "#666" }}>Number, rating and loading come from the sizing. Type the rest in the yellow cells; blank = not given.{ecr.shared?.trafos.length ? ` The tag cells offer the ${ecr.shared.trafos.length} transformers of the layout app: choose which one feeds which bus.` : ""}</small></h2>
        <SheetGrid label="Transformers" fixed columns={cols} lines={lines} nextRow={rows.length + 1} onEdit={onEdit} onUndo={() => back("past", "future")} onRedo={() => back("future", "past")} groupTitles={{ in: "Your entries", own: "", out: "Calculated" }} height={Math.min(420, 66 + rows.length * 21)} />
      </section>}
      {s && s.checks.length > 0 && <details style={{ marginTop: 8 }} open={s.checks.length <= 6}><summary><b>Points to check ({s.checks.length})</b></summary><ul style={{ margin: "4px 0" }}>{s.checks.map((c) => <li key={c}>{c}</li>)}</ul></details>}
      {s && s.imccs.length > 0 && <p style={{ color: "#555", margin: "6px 0" }}>Incomer 1 is the working supply and counted in its PMCC; Incomer 2 is standby and not counted. Drawings: {s.imccs.length} IMCC SLD{s.imccs.length === 1 ? "" : "s"} on the Load list page. <a href="/sld-view?list=pmcc&n=1" target="opd-sld-pmcc" onClick={publishTab}>SLD of {here(st).pmcc?.tag ?? "the PMCC"} in a new tab ↗</a></p>}
      {ask && <Ask key={ask.title} q={ask} close={() => setAsk(null)} />}
    </div>
  );
}

const columns = (tags: { value: string; label: string }[]): GridColumn[] => [
  { id: "tag", title: "Tag", group: "in", kind: tags.length ? "list" : "text", choices: tags, free: true, width: 100, series: true }, { id: "ratio", title: "Voltage ratio", group: "in", kind: "text", width: 110 }, { id: "vector", title: "Vector group", group: "in", kind: "text", width: 105 },
  { id: "impedance", title: "Impedance (%)", group: "in", kind: "text", width: 115 }, { id: "make", title: "Make", group: "in", kind: "text", width: 120 }, { id: "remarks", title: "Remarks", group: "in", kind: "text", width: 200 },
  { id: "pmcc", title: "PMCC", group: "out", kind: "text", width: 95 }, { id: "bus", title: "Feeds bus", group: "out", kind: "text", width: 85 }, { id: "kva", title: "Rating (kVA)", group: "out", kind: "text", width: 110 }, { id: "volt", title: "Level (V)", group: "out", kind: "text", width: 80 },
  { id: "load", title: "Load (kVA)", group: "out", kind: "text", width: 90 }, { id: "pct", title: "Loading", group: "out", kind: "text", width: 80 },
];

/** A table with a row under it that takes Excel files; each file adds a panel. */
function Drop({ kind, take, note, children }: { kind: ListKind; take: (k: ListKind, f: File[]) => Promise<void>; note: string; children: ReactNode }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const look = kind === "pmcc" ? { line: "#8FB4DE", bg: "#F4F9FF", over: "#CFE3FA" } : { line: "#6DBDB4", bg: "#F1FBF9", over: "#BFE8E1" }, name = kind.toUpperCase();
  return (
    <div data-drop={kind} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); void take(kind, Array.from(e.dataTransfer.files)); }}>
      <div style={{ overflowX: "auto" }}>{children}</div>
      <button type="button" onClick={() => input.current?.click()} style={{ display: "block", width: "100%", border: `2px ${over ? "solid" : "dashed"} ${look.line}`, background: over ? look.over : look.bg, color: "#345", borderRadius: 7, padding: "3px 8px", marginTop: 3 }}>{over ? `Release to add as ${name}` : `Drop Excel load lists here, or click, to add ${name === "PMCC" ? "a PMCC" : "an IMCC list"} (any file name)`}</button>
      <input ref={input} type="file" accept=".xlsx" multiple hidden aria-label={`Add ${name} files`} onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; void take(kind, f); }} />
      {note && <p role="alert" style={{ color: "#b3261e", margin: "3px 0" }}>{note} Needed columns: Description, Type, Amps, kW and Voltage{kind === "imcc" ? ", and W/S" : ""}.</p>}
    </div>
  );
}
