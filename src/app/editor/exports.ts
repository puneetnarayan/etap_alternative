import { renderSheetSvg, renderSymbolSheet, serializeEditorProject, SHEET_MM, UNITS_PER_MM, type EditorProject, type SymbolStyle } from "@/core/editor";

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const fileBase = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "project";
export const projectFile = (p: EditorProject) => new Blob([serializeEditorProject(p)], { type: "application/json" });

async function pdf(pages: { svg: string; width: number; height: number; mm: readonly [number, number] }[]): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  await import("svg2pdf.js");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [...pages[0].mm] });
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-99999px;top:0;width:10px;height:10px;overflow:hidden";
  document.body.appendChild(holder);
  try {
    for (const [i, pg] of pages.entries()) {
      if (i > 0) doc.addPage([...pg.mm], "landscape");
      const el = new DOMParser().parseFromString(pg.svg, "image/svg+xml").documentElement;
      holder.replaceChildren(el);
      await doc.svg(el, { x: 0, y: 0, width: pg.width / UNITS_PER_MM, height: pg.height / UNITS_PER_MM });
    }
  } finally { holder.remove(); }
  return doc.output("blob");
}

/** One page per sheet in the paper size of the sheet, at true scale, always black on white. */
export async function projectPdf(p: EditorProject, style: SymbolStyle): Promise<{ blob: Blob; warnings: string[] }> {
  const pages = p.sheets.map((s) => ({ ...renderSheetSvg(p, s.id, { style }), mm: SHEET_MM[s.size], name: s.name }));
  const warnings = pages.filter((x) => x.outside).map((x) => `${x.outside} item(s) of "${x.name}" are outside the frame`);
  if (pages.some((x) => /[^\u0000-\u00ff]/.test(x.svg))) warnings.push("some letters are not in the PDF font (only Western European letters are) and may print wrongly");
  return { blob: await pdf(pages), warnings };
}
export const symbolSheetPdf = () => pdf([{ ...renderSymbolSheet(), mm: SHEET_MM.A3 }]);
