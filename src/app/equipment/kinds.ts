import { changeField, fieldProblem, newKey, type EquipField, type EquipKind, type EquipLibrary } from "@/core";
import { editLibrary } from "../library/store";
import type { Question } from "../projects/Ask";

export const KINDS: { key: EquipKind; label: string }[] = [{ key: "trafo", label: "⚡ Transformers" }, { key: "panel", label: "🗄️ PMCC / IMCC" }, { key: "other", label: "🏗️ Other panels" },
  { key: "breaker", label: "🔲 Breakers" }, { key: "motor", label: "⚙️ Motors" }, { key: "drive", label: "🎛️ VFD / soft starters" }, { key: "ct", label: "🧲 CT / MPR" }];
export const ALL = KINDS.map((k) => k.key);
/** Id of a new entry ("q") or own field ("x_"). */
export const newId = (prefix: "q" | "x_") => (prefix === "q" ? newKey("q") : `x_${newKey("f").replace(/[^a-z0-9]/g, "").slice(0, 24)}`);
/** The menu of a column that the user added. */
export const ownFieldMenu = (lib: EquipLibrary, kind: EquipKind, f: EquipField, ask: (q: Question) => void) => [
  { label: "Rename…", run: () => ask({ title: "Rename the field", label: "Name, with the unit", value: f.title, ok: "Rename", note: "In all projects.", check: (v) => fieldProblem(lib, kind, v, f.id), run: (v) => editLibrary((l) => changeField(l, f.id, { title: v })) }) },
  { label: "Remove…", run: () => { if (window.confirm(`Remove the field "${f.title}" from all projects?\n\nThe typed values are kept but not shown. They come back when you add a field with the same name again.`)) editLibrary((l) => changeField(l, f.id, { off: true })); } },
];
