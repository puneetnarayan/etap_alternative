import { classifyFile, type ListKind } from "@/core";
import type { StoredLoadList } from "./loadListStore";

/** Saves a load list as an Excel file that can be uploaded again. */
export async function downloadList(kind: ListKind, list: StoredLoadList): Promise<void> {
  const buf = await (await import("@/core/load-list-workbook")).loadListWorkbookBuffer(list.sheet, kind, list.columns);
  const prefix = classifyFile(list.fileName)?.toLowerCase() === kind ? "" : `${kind.toUpperCase()}_`; // so that the sidebar box knows it again
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${prefix}${list.fileName.replace(/\.xlsx$/i, "").replace(/_changed$/, "")}${list.edited ? "_changed" : ""}.xlsx` });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
