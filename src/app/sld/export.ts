import { pngScale, svgFileText } from "@/core";

/** SVG file of one set drawing. */
export const svgBlob = (svg: string) => new Blob([svgFileText(svg)], { type: "image/svg+xml;charset=utf-8" });

/** High-resolution PNG (white background) of one set drawing: the SVG is drawn on a canvas at 2x. */
export async function pngBlob(svg: string, width: number, height: number): Promise<Blob> {
  const scale = pngScale(width, height);
  const url = URL.createObjectURL(svgBlob(svg));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("the drawing could not be loaded")); img.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas available");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error("the PNG could not be created"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}
