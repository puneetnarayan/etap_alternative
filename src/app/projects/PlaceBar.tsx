"use client";

import Link from "next/link";
import { needsSaving } from "@/core";
import { useShell } from "../AppShell";
import { saveToFile } from "./files";
import { BLUE, TEAL } from "./look";
import { here, open, usePlant } from "./store";
import { useLibrary } from "../library/store";

/** In the top bar: the open project and ECR, the switches for its PMCC and IMCC list, and the reminder to save. */
export default function PlaceBar() {
  const st = usePlant(), { project, ecr, pmcc, imcc } = here(st);
  const { assumptions, basis } = useShell();
  const lib = useLibrary(), error = st.error || (lib.saving ? lib.error : ""), saving = st.saving || lib.saving;
  if (!project || !ecr || !st.at) return null;
  const at = st.at;
  const pick = (label: string, look: typeof BLUE, now: string | undefined, all: { id: string; tag: string }[], key: "pmcc" | "imcc") => all.length > 0 && (
    <select aria-label={label} title={`${label} shown on the pages`} value={now ?? ""} onChange={(e) => open({ ...at, [key]: e.target.value })} style={{ font: "inherit", fontSize: 12.5, maxWidth: 108, background: look.bg, border: `1px solid ${look.line}`, borderRadius: 6, padding: "1px 2px" }}>
      {all.map((p) => <option key={p.id} value={p.id}>{p.tag}</option>)}
    </select>
  );
  return (
    <span data-place style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, minWidth: 0 }}>
      <Link href="/ecr" title={`${project.name} › ${ecr.name}: open the ECR page`} style={{ color: "#222", textDecoration: "none", maxWidth: 190, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: project.practice ? "#FFF1C9" : "#EEF4FB", border: "1px solid #CFE0F3", borderRadius: 6, padding: "1px 7px" }}>{project.practice ? "🎓 Practice" : <>{project.name} › <b>{ecr.name}</b></>}</Link>
      {pick("PMCC", BLUE, pmcc?.id, ecr.pmccs, "pmcc")}{pick("IMCC list", TEAL, imcc?.id, ecr.imccs, "imcc")}
      {st.mode === "database" && !project.practice ? <span data-saved role="status" title={error || (saving ? "Your changes are on their way to the database" : "Everything is stored in the database")} style={{ fontSize: 11.5, whiteSpace: "nowrap", color: error ? "#b3261e" : "#555" }}>{error ? "⚠ Not saved" : saving ? "☁ Saving…" : "☁ Saved"}</span>
        : needsSaving(project) && <button type="button" onClick={() => saveToFile([project], { assumptions, basis })} aria-label="Save project to a file" title="The project has changes that are not saved to a file yet. It is kept in this browser only: click to save a file." style={{ background: "#FFE9B8", padding: "0 6px", fontSize: 13 }}>💾</button>}
    </span>
  );
}
