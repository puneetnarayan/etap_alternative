"use client";

import { library } from "../library/store";
import { copyEcr, copyProject, nextTag, parseProjectFile, projectFile, type DesignBasisSettings, type MccAssumptions, type PlantProject } from "@/core";
import { add, edit, flush, open, plant } from "./store";

export function download(data: BlobPart, name: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const fileBase = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "project";

/** Saves projects to one file: the backup, and the way to another computer. */
export function saveToFile(projects: PlantProject[], basis: { assumptions: MccAssumptions; basis: DesignBasisSettings }, mark = true) {
  const savedAt = new Date().toISOString();
  const out = projects.map((p) => ({ ...p, savedAt }));
  const l = library();
  download(projectFile(out, { ...(l.ready && (l.lib.entries.length || l.lib.fields.length) ? { library: l.lib } : {}), ...basis, basis: { ...basis.basis, mpcbMaxA: basis.basis.mpcbMaxA ?? 0 } }), `${projects.length === 1 ? fileBase(projects[0].name) : "All_projects"}_${savedAt.slice(0, 10)}.opd-project.json`);
  if (mark && plant().mode !== "database") for (const p of projects) edit(p.id, (x) => ({ ...x, savedAt }), true);
  void flush();
}
export async function readProjectFile(f: File): Promise<ReturnType<typeof parseProjectFile>> {
  try { return parseProjectFile(await f.text()); } catch (e) { return { error: `The file could not be read: ${(e as Error).message}` }; }
}
/** The file over the stored project: ECRs that are not in the file stay, new ones get a new number, and the names of the database stay. */
function over(p: PlantProject) {
  const fresh = new Map(p.ecrs.map((e) => [e.id, copyEcr(e)]));
  return (x: PlantProject): PlantProject => ({ ...x, ecrs: [...x.ecrs.map((e) => { const f = p.ecrs.find((y) => y.id === e.id); return f ? { ...f, name: e.name, shared: e.shared } : e; }), ...p.ecrs.filter((e) => !x.ecrs.some((y) => y.id === e.id)).map((e) => fresh.get(e.id)!)] });
}
/** Puts the projects of a file here. The ones that are here already: the file's version replaces them, or comes in beside them. */
export function takeIn(projects: PlantProject[], replace: boolean) {
  for (const p of projects) {
    const have = plant().projects.find((x) => x.id === p.id);
    if (plant().mode === "database") {
      if (have && replace) { edit(p.id, over(p)); const at = plant().at; if (at?.project === p.id) open(at); }
      else { const names = plant().projects.map((x) => x.name), n = have ? `${p.name} (from file)` : p.name; add(copyProject(p, names.some((x) => x.toLowerCase() === n.toLowerCase()) ? nextTag(`${n} copy`, names) : n)); }
    } else if (!have) add(p);
    else if (replace) { edit(p.id, () => p, true); const at = plant().at; if (at?.project === p.id) open(at); }
    else add(copyProject(p, `${p.name} (from file)`));
  }
}
