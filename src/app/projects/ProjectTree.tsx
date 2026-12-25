"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import type { Ecr, PlantProject } from "@/core";
import { presetTab } from "../chrome";
import { here, open, usePlant } from "./store";

const row = (depth: number, on: boolean): CSSProperties => ({ display: "flex", alignItems: "center", gap: 5, width: "100%", boxSizing: "border-box", padding: `2px 6px 2px ${4 + depth * 13}px`, border: "none", borderLeft: `4px solid ${on ? "#4A86C5" : "transparent"}`, borderRadius: 7, background: on ? "#D6E6F7" : "transparent", fontWeight: on ? 600 : 400, color: "#222", font: "inherit", fontSize: 13, textAlign: "left", cursor: "pointer", overflow: "hidden", whiteSpace: "nowrap" });

/** The projects in the sidebar. The open ECR is unfolded; a click opens another ECR or panel. */
export default function ProjectTree() {
  const st = usePlant(), { project, ecr, pmcc, imcc } = here(st);
  const router = useRouter(), path = usePathname();
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const unfolded = (id: string, now: boolean) => folds[id] ?? now;
  const twist = (id: string, now: boolean, name: string) => <span role="button" aria-label={`${unfolded(id, now) ? "Fold" : "Unfold"} ${name}`} onClick={(e) => { e.stopPropagation(); setFolds({ ...folds, [id]: !unfolded(id, now) }); }} style={{ width: 12, flexShrink: 0 }}>{unfolded(id, now) ? "▾" : "▸"}</span>;
  const line = (p: PlantProject, e: Ecr) => {
    const now = e.id === ecr?.id && p.id === project?.id;
    const to = (panel?: { pmcc?: string; imcc?: string }) => open({ project: p.id, ecr: e.id, ...(now ? { pmcc: pmcc?.id, imcc: imcc?.id } : {}), ...panel });
    return (
      <div key={e.id}>
        <div role="button" tabIndex={0} title={e.name} onKeyDown={(k) => { if (k.key === "Enter") { to(); router.push("/ecr"); } }} onClick={() => { to(); router.push("/ecr"); }} style={row(1, now && path === "/ecr")}>{twist(e.id, now, e.name)}<span aria-hidden>🏢</span><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{e.name}</span></div>
        {unfolded(e.id, now) && <>
          {e.pmccs.map((x) => <button key={x.id} type="button" title={`Open ${x.tag}${x.list ? `: ${x.list.fileName}` : " (no load list)"}`} aria-pressed={now && pmcc?.id === x.id} onClick={() => { to({ pmcc: x.id }); presetTab("load-list", "pmcc"); if (path === "/" || path === "/ecr" || path === "/imcc") router.push("/load-list"); }} style={row(3, now && pmcc?.id === x.id)}><span aria-hidden>🔌</span>{x.tag}</button>)}
          {e.imccs.map((x) => <button key={x.id} type="button" title={`Open ${x.tag}${x.list ? `: ${x.list.fileName}` : " (no load list)"}`} aria-pressed={now && imcc?.id === x.id} onClick={() => { to({ imcc: x.id }); router.push("/imcc"); }} style={{ ...row(3, now && imcc?.id === x.id), ...(now && imcc?.id === x.id ? { background: "#BFE6DF", borderLeftColor: "#009688" } : {}) }}><span aria-hidden>🧩</span>{x.tag}</button>)}
        </>}
      </div>
    );
  };
  const shown = [...st.projects.filter((p) => !p.practice), ...st.projects.filter((p) => p.practice && p.id === project?.id)];
  return (
    <section aria-label="Projects" style={{ clear: "right", marginBottom: 6 }}>
      <Link href="/" aria-current={path === "/" ? "page" : undefined} style={{ ...row(0, path === "/"), textDecoration: "none", padding: "5px 8px" }}><span aria-hidden>🏭</span>Projects / departments</Link>
      <div style={{ maxHeight: "34vh", overflowY: "auto" }}>
        {shown.map((p) => { const now = p.id === project?.id; return (
          <div key={p.id}>
            <div role="button" tabIndex={0} title={p.name} onKeyDown={(k) => { if (k.key === "Enter") setFolds({ ...folds, [p.id]: !unfolded(p.id, now) }); }} onClick={() => setFolds({ ...folds, [p.id]: !unfolded(p.id, now) })} style={row(0, false)}>{twist(p.id, now, p.name)}<b style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{p.practice ? "🎓 " : ""}{p.name}</b><small style={{ marginLeft: "auto", color: "#777" }}>{p.ecrs.length} ECR</small></div>
            {unfolded(p.id, now) && p.ecrs.map((e) => line(p, e))}
          </div>
        ); })}
      </div>
    </section>
  );
}
