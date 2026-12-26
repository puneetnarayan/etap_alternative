import { drawSet, renderImccSvg, type DesignBasisSettings, type DrawNotes, type HvData, type ImccDesignSet, type SldModel, type SldStyle } from "@/core";

/**
 * One A3 landscape page per set (second style: then one page per transformer of the set, larger): a title block, the drawing (vector) and a footer. The libraries are loaded only when the
 * button is clicked. The text of the title block uses plain Latin-1 characters (standard PDF font).
 */
export interface SldPdfMeta {
  fileName: string;
  standbyOn: boolean;
  style: SldStyle;
  hv: HvData;
}

export async function buildSldPdf(model: SldModel, meta: SldPdfMeta): Promise<Blob> {
  const pages = model.sets.flatMap((set) => [{ set, section: undefined as number | undefined }, ...(meta.style === "ansi" ? set.sections.map((_, section) => ({ set, section })) : [])]);
  return build(pages.map(({ set, section }) => ({
    title: `Single-line diagram - set ${set.index} of ${model.sets.length}${section === undefined ? "" : `, transformer ${set.sections[section].name}`}`,
    head: [
      `${model.voltageV} V level (currents at ${model.secondaryV} V), 6.6 kV / ${(model.secondaryV / 1000).toFixed(3)} kV, ${set.size} x ${model.ratingKva} kVA transformers in this set (${model.transformers} in total)`,
      `Set load ${Math.round(set.kva).toLocaleString("en-US")} kVA of ${Math.round(set.capacityKva).toLocaleString("en-US")} kVA capacity${meta.standbyOn ? `; with standby ${Math.round(set.kvaWithStandby).toLocaleString("en-US")} kVA (${set.withinLimitWithStandby ? "within the limit" : "OVER the limit"})` : ""}`,
      `Source: ${meta.fileName || "load list"}`,
    ],
    draw: () => drawSet(model, set, { standbyOn: meta.standbyOn, style: meta.style, hv: meta.hv, section }),
  })), "Preliminary - not for construction. Currents at 415 V, indicative CT primaries (primary/1/1 A); cable sizes, fault level, LSIG settings, Icu and Ics are not covered.");
}

/** One A3 page per IMCC. */
export const buildImccPdf = (design: ImccDesignSet, fileName: string, basis: DesignBasisSettings, notes?: DrawNotes): Promise<Blob> => build(design.imccs.map((m) => ({
  title: `Single-line diagram - ${m.tag} (${m.index} of ${design.imccs.length})`,
  head: [`${design.voltageV} V, ${m.bus.loads.length} feeders (${m.bus.working} working, ${m.bus.standby} standby, ${m.bus.spare} spare). Normal state: both incomers ON, bus coupler OFF.`, `Source: ${fileName || "IMCC load list"}`],
  draw: () => renderImccSvg(m, { voltageV: design.voltageV, basis, notes }),
})), "Preliminary - not for construction. Cables, CTs of the incomers and bus coupler, and fault level are not covered.");

interface PdfPage { title: string; head: string[]; draw: () => { svg: string; width: number; height: number } }
async function build(pages: PdfPage[], foot: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  await import("svg2pdf.js");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3" });
  const PW = 420;
  const PH = 297;
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-99999px;top:0;width:10px;height:10px;overflow:hidden";
  document.body.appendChild(holder);
  try {
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (i > 0) doc.addPage("a3", "landscape");
      doc.setDrawColor(43, 50, 56);
      doc.setLineWidth(0.2); // the drawing of the page before leaves its own width
      doc.rect(8, 8, PW - 16, PH - 16);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(15);
      doc.text(page.title, 14, 19);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      page.head.forEach((t, k) => doc.text(t, 14, 26 + k * 5));
      const holderSvg = page.draw();
      const el = new DOMParser().parseFromString(holderSvg.svg, "image/svg+xml").documentElement;
      holder.replaceChildren(el);
      const boxX = 12;
      const boxY = 44;
      const boxW = PW - 24;
      const boxH = PH - boxY - 16;
      const k = Math.min(boxW / holderSvg.width, boxH / holderSvg.height);
      const w = holderSvg.width * k;
      const h = holderSvg.height * k;
      await doc.svg(el, { x: boxX + (boxW - w) / 2, y: boxY, width: w, height: h });
      doc.setFontSize(8);
      doc.setTextColor(90, 100, 110);
      doc.text(foot, 14, PH - 11);
      doc.text(`Sheet ${i + 1} of ${pages.length}`, PW - 14, PH - 11, { align: "right" });
      doc.setTextColor(0, 0, 0);
    }
  } finally {
    holder.remove();
  }
  return doc.output("blob");
}
