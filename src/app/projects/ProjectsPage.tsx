"use client";

import { editLibrary, library, useLibrary } from "../library/store";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { DEFAULT_DESIGN_BASIS, copyEcr, copyProject, fmtInt, fmtPct, needsSaving, newEcr, newProject, nextTag, sanitizeDesignBasis, mergeLibrary, sanitizeLibrary, type Ecr, type EcrSummary, type PlantProject } from "@/core";
import { useShell } from "../AppShell";
import { sanitizeAssumptions } from "../designBasisStore";
import Ask, { type Question } from "./Ask";
import { readProjectFile, saveToFile, takeIn } from "./files";
import { BLUE, More, Status, TEAL, chip } from "./look";
import { add, copyToDatabase, edit, logOut, open, openPractice, remove, usePlant } from "./store";
import { useSummaries } from "./useSummary";

const GREEN = "#D5EFDD", SKY = "#DDEBFA";
const n = (x: number, one: string) => `${x} ${one}`;

/** The start page: every project / department with its ECRs. */
export default function ProjectsPage() {
  const st = usePlant(), router = useRouter();
  const { assumptions, setAssumptions, basis, setBasis } = useShell();
  useLibrary(); // read here, for the project files
  const [ask, setAsk] = useState<Question | null>(null);
  const [find, setFind] = useState("");
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const real = useMemo(() => st.projects.filter((p) => !p.practice), [st.projects]);
  const ecrs = useMemo(() => real.flatMap((p) => p.ecrs), [real]);
  const summary = useSummaries(ecrs);
  const has = (t: string) => t.toLowerCase().includes(find.trim().toLowerCase());
  const shown = real.map((p) => ({ p, ecrs: has(p.name) ? p.ecrs : p.ecrs.filter((e) => has(e.name) || [...e.pmccs, ...e.imccs].some((x) => has(x.tag))) })).filter((x) => x.ecrs.length || has(x.p.name));

  const unused = (names: string[], but = "") => (v: string) => (v.toLowerCase() !== but.toLowerCase() && names.some((x) => x.toLowerCase() === v.toLowerCase()) ? "This name is in use." : undefined);
  const names = real.map((p) => p.name);
  const db = st.mode === "database", [copying, setCopying] = useState(false);
  const ofLayout = (p: PlantProject) => p.ecrs.some((e) => e.shared?.layout);
  const toSave = (p: PlantProject) => !db && needsSaving(p); // in the database: a file is only a backup
  const inLayout = (what: string) => window.alert(`"${what}" is also used by the layout app. Rename or remove it there; the change then shows here.`);
  const goTo = (project: string, ecr: string) => { open({ project, ecr }); router.push("/ecr"); };
  const addEcr = (p: PlantProject) => setAsk({ title: `New ECR in ${p.name}`, label: "Name of the ECR (electrical control room)", value: nextTag("ECR", p.ecrs.map((e) => e.name.split(" ")[0])), ok: "Add ECR", check: unused(p.ecrs.map((e) => e.name)), run: (v) => { const e = newEcr(v); edit(p.id, (x) => ({ ...x, ecrs: [...x.ecrs, e] })); goTo(p.id, e.id); } });
  const addProject = () => setAsk({ title: "New project / department", label: "Name", value: "", ok: "Add project", check: unused(names), run: (v) => { add(newProject(v)); } });
  const projectMenu = (p: PlantProject): [string, () => void][] => [
    ["Rename…", () => ofLayout(p) ? inLayout(p.name) : setAsk({ title: "Rename project / department", label: "Name", value: p.name, ok: "Rename", check: unused(names, p.name), run: (v) => edit(p.id, (x) => ({ ...x, name: v })) })],
    ["Save to a file", () => saveToFile([p], { assumptions, basis })],
    ["Copy", () => add(copyProject(p, nextTag(`${p.name} copy`, names)))],
    ["Delete…", () => { if (ofLayout(p)) { inLayout(p.name); return; } if (window.confirm(`Delete the project "${p.name}" with ${n(p.ecrs.length, "ECR")} ${db ? "for everyone" : "from this browser"}?\n\nThis cannot be undone.${toSave(p) ? " It has changes that are not saved to a file." : ""}`)) remove(p.id); }],
  ];
  const ecrMenu = (p: PlantProject, e: Ecr): [string, () => void][] => [
    ["Rename…", () => e.shared?.layout ? inLayout(e.name) : setAsk({ title: "Rename ECR", label: "Name", value: e.name, ok: "Rename", check: unused(p.ecrs.map((x) => x.name), e.name), run: (v) => edit(p.id, (x) => ({ ...x, ecrs: x.ecrs.map((y) => (y.id === e.id ? { ...y, name: v } : y)) })) })],
    ["Copy…", () => setAsk({ title: `Copy ${e.name}`, label: "Into project / department", value: p.id, choices: real.map((x) => ({ value: x.id, label: x.name })), ok: "Copy", run: (v) => { const c = copyEcr(e); edit(v, (x) => ({ ...x, ecrs: [...x.ecrs, { ...c, name: x.ecrs.some((y) => y.name === e.name) ? nextTag(`${e.name} copy`, x.ecrs.map((y) => y.name)) : e.name }] })); } })],
    ["Delete…", () => {
      if (e.shared?.layout) { // the ECR itself belongs to the layout app
        if (window.confirm(`"${e.name}" is used by the layout app, so it stays in the list.\n\nRemove its ${n(e.pmccs.length, "PMCC")} and ${n(e.imccs.length, "IMCC list")}, the feeds and the transformer details from this app? The layout is not touched.`)) { if (st.at?.ecr === e.id) open(null); edit(p.id, (x) => ({ ...x, ecrs: x.ecrs.map((y) => (y.id === e.id ? { ...y, pmccs: [], imccs: [], feeds: {}, trafos: {}, equip: {} } : y)) })); }
        return;
      }
      if (window.confirm(`Delete "${e.name}" with ${n(e.pmccs.length, "PMCC")} and ${n(e.imccs.length, "IMCC list")}?\n\nThis cannot be undone.`)) { if (st.at?.ecr === e.id) open(null); edit(p.id, (x) => ({ ...x, ecrs: x.ecrs.filter((y) => y.id !== e.id) })); }
    }],
  ];

  const readFile = async (f: File | undefined) => {
    if (!f) return;
    const r = await readProjectFile(f);
    if ("error" in r) { setNote({ text: `"${f.name}": ${r.error}`, bad: true }); return; }
    const finish = (replace: boolean) => {
      takeIn(r.projects, replace);
      setNote({ text: `Opened from "${f.name}": ${r.projects.map((p) => p.name).join(", ")}.` });
      const b = (r.basis ?? {}) as { assumptions?: unknown; basis?: unknown; library?: unknown };
      if (b.library) { const more = sanitizeLibrary(b.library); if (library().ready) editLibrary((l) => mergeLibrary(l, more)); else setNote({ text: "The projects were opened, but the library could not be read, so the library of the file was not taken over. Reload the page and open the file again.", bad: true }); } // the entries and own fields that the items use; nothing here is changed
      if (!b.assumptions || !b.basis) return;
      const a2 = sanitizeAssumptions(b.assumptions), b2 = sanitizeDesignBasis(b.basis);
      const flat = (v: unknown) => JSON.stringify(Object.entries(v as object).sort(([x], [y]) => (x < y ? -1 : 1)));
      if ((flat(a2) !== flat(assumptions) || flat(b2) !== flat({ ...DEFAULT_DESIGN_BASIS, ...basis })) && window.confirm("The file was made with other design basis values than the ones used here. The results then differ from those in the file.\n\nOK: use the values of the file, for all projects.\nCancel: keep the values used here.")) { setAssumptions(a2); setBasis(b2); }
    };
    const twice = r.projects.filter((p) => st.projects.some((x) => x.id === p.id));
    if (!twice.length) finish(false);
    else setAsk({ title: "Already here", label: `${twice.map((p) => p.name).join(", ")}: this browser has a version of its own`, value: "beside", choices: [{ value: "beside", label: "Keep both: open the file as a copy" }, { value: "replace", label: "Replace the version in this browser with the file" }], ok: "Open", run: (v) => finish(v === "replace") });
  };

  const card = (p: PlantProject, e: Ecr, s: EcrSummary | undefined) => (
    <div key={e.id} className="pj-card" role="link" tabIndex={0} aria-label={`Open ${e.name}`} onClick={() => goTo(p.id, e.id)} onKeyDown={(k) => { if (k.key === "Enter" && k.target === k.currentTarget) goTo(p.id, e.id); }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}><b style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>🏢 {e.name}{e.shared?.department ? <small style={{ fontWeight: 400, color: "#666" }}> · {e.shared.department}</small> : null}</b><Status s={s} /><More name={e.name} items={ecrMenu(p, e)} /></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, margin: "5px 0" }}>{e.pmccs.map((x) => <span key={x.id} style={chip(BLUE)}>{x.tag}</span>)}{s ? s.imccs.map((x) => <span key={x.tag} style={chip(TEAL)}>{x.tag}</span>) : e.imccs.map((x) => <span key={x.id} style={chip(TEAL)}>{x.tag}</span>)}</div>
      <div style={{ color: "#666", fontSize: 12 }}>{s?.status === "empty" ? "Open it and add a PMCC or IMCC load list" : s ? [...s.pmccs.flatMap((x) => x.groups).reduce((m, g) => m.set(g.ratingKva, (m.get(g.ratingKva) ?? 0) + g.count), new Map<number, number>())].map(([k, c]) => `${c} × ${fmtInt(k)} kVA`).concat(s.worstPct !== undefined ? [`highest set loading ${fmtPct(s.worstPct)} %`] : []).join(" · ") : " "}</div>
    </div>
  );
  return (
    <main onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); void readFile(e.dataTransfer.files[0]); }} style={{ minHeight: "calc(100dvh - var(--top, 34px) - 20px)", outline: over ? "3px dashed #7fc9ac" : undefined }}>
      <style>{".pj-card{border:1px solid #d9d9d9;border-radius:8px;padding:7px 9px;background:#fff;color:#222;cursor:pointer}.pj-card:hover,.pj-card:focus-visible{border-color:#4A86C5;box-shadow:0 1px 5px rgba(0,0,0,.14)}.pj-add{border:2px dashed #cbbf9f;border-radius:8px;background:#FFFDF7;color:#7a6f58;min-height:66px}"}</style>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 6 }}>
        <h1 style={{ margin: 0, fontSize: 19 }}>Projects / departments</h1><span style={{ flex: 1 }} />
        {real.length > 0 && <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find a project, ECR or panel" style={{ width: 130, padding: "2px 8px" }} />}
        <button type="button" onClick={addProject} style={{ background: GREEN }}>+ Project / department</button>
        <button type="button" onClick={() => input.current?.click()} title="Open a project file (.opd-project.json), or drop it on this page" style={{ background: SKY }}>⬆ Open project file</button>
        {real.length > 0 && <button type="button" onClick={() => saveToFile(real, { assumptions, basis })} title="All projects in one file" style={{ background: SKY }}>💾 Save all</button>}
        {db && <button type="button" onClick={() => void logOut()} title="Ends the session on this computer">Log out</button>}
        <input ref={input} type="file" accept=".json" hidden aria-label="Project file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void readFile(f); }} />
      </div>
      {db && st.local.length > 0 && <div role="region" aria-label="Projects of this browser" style={{ background: "#FFF4D6", border: "1px solid #E9CF8B", color: "#222", borderRadius: 8, padding: "6px 12px", marginBottom: 6 }}>
        <b>Only in this browser, not in the database:</b> {st.local.map((p) => `${p.name} (${p.ecrs.map((e) => e.name).join(", ") || "no ECR"})`).join("; ")}.{" "}
        <button type="button" disabled={copying} onClick={async () => { setCopying(true); try { await copyToDatabase(); } finally { setCopying(false); } }} style={{ background: "#D5EFDD" }}>{copying ? "Copying…" : "Copy to the database"}</button>{" "}
        <button type="button" onClick={() => saveToFile(st.local, { assumptions, basis }, false)}>💾 Save to a file</button>
      </div>}
      {st.error && <p role="alert" style={{ background: "#FBE3E1", padding: "4px 10px", borderRadius: 6 }}>{st.error}</p>}
      {note && <p role={note.bad ? "alert" : "status"} style={{ background: note.bad ? "#FBE3E1" : "#E3F6E7", padding: "3px 10px", borderRadius: 6, margin: "0 0 6px" }}>{note.text} <button type="button" onClick={() => setNote(null)}>OK</button></p>}
      {st.ready && real.length === 0 && (
        <div style={{ border: "2px dashed #cbbf9f", background: "#FFFDF7", color: "#222", borderRadius: 10, padding: "26px 16px", textAlign: "center" }}>
          <p style={{ margin: "0 0 10px", fontSize: 16 }}><b>No project yet.</b> A project or department holds its ECRs; each ECR holds its PMCCs, IMCCs and transformers.</p>
          <button type="button" onClick={addProject} style={{ background: GREEN, fontSize: 15, padding: "6px 16px" }}>+ Add the first project / department</button>
        </div>
      )}
      {shown.map(({ p, ecrs: list }) => {
        const all = p.ecrs.map((e) => summary(e.id)), pm = p.ecrs.reduce((c, e) => c + e.pmccs.length, 0), im = all.reduce((c, s) => c + (s?.imccs.length ?? 0), 0), kva = all.reduce((c, s) => c + (s?.kva ?? 0), 0);
        return (
          <section key={p.id} aria-label={p.name} style={{ border: "1px solid #DDD9CC", borderRadius: 9, marginBottom: 8, overflow: "hidden" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", background: "#EFEDE4", color: "#222", padding: "3px 9px" }}>
              <b style={{ fontSize: 14.5 }}>🏭 {p.name}</b><small style={{ color: "#555" }}>{[n(p.ecrs.length, "ECR"), n(pm, "PMCC"), n(im, "IMCC"), kva ? `${fmtInt(kva)} kVA` : ""].filter(Boolean).join(" · ")}</small>
              <span style={{ flex: 1 }} />
              {toSave(p) && <button type="button" onClick={() => saveToFile([p], { assumptions, basis })} title="Kept in this browser only until you save a file" style={{ background: "#FFE9B8", padding: "0 8px", fontSize: 12.5 }}>💾 Not saved to a file</button>}
              <button type="button" onClick={() => addEcr(p)} style={{ background: GREEN, padding: "0 8px" }}>+ ECR</button><More name={p.name} items={projectMenu(p)} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(255px, 1fr))", gap: 8, padding: 8 }}>
              {list.map((e) => card(p, e, summary(e.id)))}
              {!find && <button type="button" className="pj-add" onClick={() => addEcr(p)}>+ Add ECR</button>}
            </div>
          </section>
        );
      })}
      {find && shown.length === 0 && <p>Nothing found for “{find}”.</p>}
      <p style={{ fontSize: 12.5, color: "#555" }}>
        {db ? "Projects are stored in the team database and shared with the layout app. Changes are saved by themselves; a project file is an extra backup. " : "Projects are kept in this browser. Clearing the browser data deletes them, so save them to a file; the file also opens on another computer. "}The design basis is the same for all projects.{" "}
        <button type="button" onClick={() => { openPractice(); router.push("/ecr"); }} style={{ padding: "0 8px", fontSize: 12.5, background: "#FFF1C9" }}>🎓 Open the practice project</button> to try the app; it is not counted here.
      </p>
      {ask && <Ask key={ask.title + ask.value} q={ask} close={() => setAsk(null)} />}
    </main>
  );
}
