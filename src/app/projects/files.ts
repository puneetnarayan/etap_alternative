"use client";

import { copyProject, parseProjectFile, projectFile, type DesignBasisSettings, type MccAssumptions, type PlantProject } from "@/core";
import { add, edit, flush, open, plant } from "./store";

export function download(data: BlobPart, name: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const fileBase = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "project";

/** Saves projects to one file: the backup, and the way to another computer. */
export function saveToFile(projects: PlantProject[], basis: { assumptions: MccAssumptions; basis: DesignBasisSettings }) {
  const savedAt = new Date().toISOString();
  const out = projects.map((p) => ({ ...p, savedAt }));
  download(projectFile(out, { ...basis, basis: { ...basis.basis, mpcbMaxA: basis.basis.mpcbMaxA ?? 0 } }), `${projects.length === 1 ? fileBase(projects[0].name) : "All_projects"}_${savedAt.slice(0, 10)}.opd-project.json`);
  for (const p of projects) edit(p.id, (x) => ({ ...x, savedAt }), true);
  void flush();
}
export async function readProjectFile(f: File): Promise<ReturnType<typeof parseProjectFile>> {
  try { return parseProjectFile(await f.text()); } catch (e) { return { error: `The file could not be read: ${(e as Error).message}` }; }
}
/** Puts the projects of a file here. The ones that are here already: the file's version replaces them, or comes in beside them. */
export function takeIn(projects: PlantProject[], replace: boolean) {
  for (const p of projects) {
    const have = plant().projects.find((x) => x.id === p.id);
    if (!have) add(p);
    else if (replace) { edit(p.id, () => p, true); const at = plant().at; if (at?.project === p.id) open(at); }
    else add(copyProject(p, `${p.name} (from file)`));
  }
}
