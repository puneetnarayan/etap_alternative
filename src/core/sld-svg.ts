import { breakerLabel } from "./mcc-breaker";
import type { SldFeeder, SldModel, SldSet } from "./sld";

/**
 * Draws one set of an SLD model as a self-contained SVG string (literal colours and a standard font, so the same
 * drawing is used on screen and in the PDF). Every text is escaped. Only plain Latin-1 characters are used, because the
 * PDF fonts have no others.
 */

export const SLD_COLORS = {
  line: "#2b3238", muted: "#5d666e", text: "#1d2227", acb: "#80DEEA", coupler: "#FFF9C4", mccb: "#FFFFFF", dol: "#BACEF3", vfd: "#CBFBB1",
  feeder: "#D8D4CA", block: "#E8D5C0", review: "#FFC7CE", ok: "#1E7B34", over: "#B3261E", ink: "#1b1b1b",
} as const;

const C = SLD_COLORS;
const FONT = "Helvetica, Arial, sans-serif";
export const SLD_COL = 96;
const X0 = 270;
const ROWH = 345;
const MARGIN_TOP = 24;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

function wrap(s: string, n = 13): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(/\s+/)) {
    if ((cur + " " + w).trim().length <= n) cur = (cur + " " + w).trim();
    else {
      if (cur) out.push(cur);
      cur = w;
      while (cur.length > n) { out.push(cur.slice(0, n)); cur = cur.slice(n); }
    }
  }
  if (cur) out.push(cur);
  return out.slice(0, 4);
}

interface TextOpts { size?: number; bold?: boolean; anchor?: "start" | "middle" | "end"; fill?: string }
const text = (x: number, y: number, t: string, o: TextOpts = {}) =>
  `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? "middle"}" font-family="${FONT}" font-size="${o.size ?? 11}"${o.bold ? ' font-weight="bold"' : ""} fill="${o.fill ?? C.text}">${esc(t)}</text>`;
const line = (x1: number, y1: number, x2: number, y2: number, w = 1.6, dash = "") =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${C.line}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
const rect = (x: number, y: number, w: number, h: number, fill: string, dash = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${C.line}" stroke-width="1.4"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
const circle = (cx: number, cy: number, r: number, fill = "none", dash = "") =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${C.line}" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
/** An X drawn with two lines (a breaker symbol): no special character needed. */
const cross = (cx: number, cy: number, h = 6) => line(cx - h, cy - h, cx + h, cy + h, 1.4) + line(cx - h, cy + h, cx + h, cy - h, 1.4);

function breakerTexts(f: SldFeeder): [string, string] {
  if (f.breaker.kind === "REVIEW") return ["REVIEW", `${fmt(f.designA)} A req.`];
  return [f.breaker.kind === "EDO ACB" ? "EDO ACB" : "MCCB", `${f.breaker.ratingA} A`];
}

export interface SldSvg { svg: string; width: number; height: number }

/** The drawing of one set. `standbyOn` also shows the section loading with the standby feeders counted. */
export function renderSetSvg(model: SldModel, set: SldSet, opts: { standbyOn?: boolean } = {}): SldSvg {
  const on = !!opts.standbyOn;
  const maxDrops = Math.max(...set.sections.map((s) => s.feeders.length), 1);
  const busEnd = X0 + maxDrops * SLD_COL + 10;
  const width = busEnd + 300;
  const height = set.sections.length * ROWH + 30;
  let g = "";

  set.sections.forEach((sec, ri) => {
    const yb = MARGIN_TOP + ri * ROWH + 70;
    const be = X0 + sec.feeders.length * SLD_COL + 10;
    // Supply, transformer, incomer CT and ACB
    g += text(34, yb - 24, "6.6 kV", { size: 10.5, fill: C.muted }) + line(34, yb - 16, 34, yb) + line(34, yb, 82, yb);
    g += circle(96, yb, 15) + circle(116, yb, 15);
    g += text(106, yb - 28, `${sec.name}  ${fmt(model.ratingKva)} kVA`, { bold: true, size: 11.5 }) + text(106, yb + 34, `6.6/${(model.voltageV / 1000).toFixed(3)} kV`, { size: 10.5, fill: C.muted });
    g += line(131, yb, 168, yb) + circle(178, yb, 7) + line(185, yb, 206, yb);
    g += text(178, yb - 14, model.incomerCtA ? `CT ${model.incomerCtA}/1 A` : "CT: to be provided", { size: 10.5, fill: C.muted });
    g += rect(206, yb - 11, 22, 22, C.acb) + cross(217, yb);
    g += text(217, yb + 30, model.incomerAcbA ? `EDO ACB ${fmt(model.incomerAcbA)} A` : "ACB: to be provided", { bold: true, size: 11.5 });
    g += text(217, yb + 44, `Irated ${fmt(model.ratedCurrentA)} A`, { size: 10.5, fill: C.muted });
    g += line(228, yb, X0, yb);
    // Bus
    g += line(X0, yb, be, yb, 5);
    g += text(X0 + 4, yb - 12, `Bus ${sec.name}   ${fmt(sec.kva)} kVA   ${sec.loadingPct.toFixed(1)} %`, { bold: true, size: 11.5, anchor: "start" });
    if (on && (sec.standbyKva > 0 || sec.offKva > 0)) {
      g += text(X0 + 4, yb - 26, `with standby ${fmt(sec.kvaWithStandby)} kVA   ${sec.loadingPctWithStandby.toFixed(1)} %   ${sec.withinLimitWithStandby ? "within the limit" : "OVER the limit"}`,
        { bold: true, size: 11, anchor: "start", fill: sec.withinLimitWithStandby ? C.ok : C.over });
    }
    // Feeders
    sec.feeders.forEach((f, i) => {
      const x = X0 + 28 + i * SLD_COL;
      const [k1, k2] = breakerTexts(f);
      const dash = f.standby ? "4 2" : "";
      g += line(x, yb, x, yb + 28, 1.6, dash);
      g += rect(x - 8, yb + 28, 16, 18, f.breaker.kind === "EDO ACB" ? C.acb : f.breaker.kind === "REVIEW" ? C.review : C.mccb, dash);
      g += text(x + 12, yb + 38, k1, { size: 10.5, fill: C.muted, anchor: "start" }) + text(x + 12, yb + 50, k2, { bold: true, size: 11.5, anchor: "start" });
      let ys = yb + 84;
      if (f.ctPrimaryA) {
        g += line(x, yb + 46, x, yb + 80, 1.6, dash) + circle(x, yb + 86, 6) + text(x + 11, yb + 90, `CT ${f.ctPrimaryA}/1`, { size: 10.5, fill: C.muted, anchor: "start" });
        ys = yb + 112;
      }
      g += line(x, f.ctPrimaryA ? yb + 92 : yb + 46, x, ys + 4, 1.6, dash);
      const cy = ys + 18;
      if (f.type === "BLOCK") g += rect(x - 13, ys + 4, 26, 26, C.block, "3 2") + text(x, cy + 4, "F", { bold: true, fill: C.ink });
      else if (f.type === "FEEDER") g += rect(x - 13, ys + 4, 26, 26, C.feeder, dash) + text(x, cy + 4, "F", { bold: true, fill: C.ink });
      else g += circle(x, cy, 14, f.type === "VFD" ? C.vfd : C.dol, dash) + text(x, cy + 4, f.type === "VFD" ? "VFD" : "M", { bold: true, size: f.type === "VFD" ? 9 : 12, fill: C.ink });
      let ty = cy + 30;
      for (const l of wrap(f.description)) { g += text(x, ty, l); ty += 12; }
      if (f.type === "BLOCK") {
        const [a, b] = (f.note ?? "").split(", ");
        g += text(x, ty + 2, a, { size: 10.5, fill: C.muted }) + text(x, ty + 14, b ?? "", { size: 10.5, fill: C.muted });
      } else {
        g += text(x, ty + 2, `${f.ratedKw ? `${fmt(f.ratedKw)} kW - ` : ""}${fmt(f.currentA)} A`, { size: 10.5, fill: C.muted });
        const off = on && !f.standby && !!f.replacedBy;
        g += text(x, ty + 14, f.standby ? (on ? `STANDBY ${fmt(f.standbyKva)} kVA` : "STANDBY (not counted)") : off ? "OFF: standby ON" : `${fmt(f.kva)} kVA`, { size: f.standby || off ? 9.5 : 10.5, fill: f.standby || off ? C.over : C.muted, bold: f.standby || off });
        if (f.standby && f.replaces) g += text(x, ty + 26, "replaces", { size: 9, fill: C.muted }) + text(x, ty + 37, f.replaces.length > 17 ? `${f.replaces.slice(0, 16)}.` : f.replaces, { size: 9, fill: C.muted });
      }
    });
    // Bus coupler to the next section, on a riser at the right
    if (ri < set.sections.length - 1) {
      const xc = busEnd + 70;
      const ya = yb;
      const yb2 = yb + ROWH;
      const next = X0 + set.sections[ri + 1].feeders.length * SLD_COL + 10;
      g += line(be, ya, xc, ya, 5) + line(xc, ya, xc, yb2) + line(xc, yb2, next, yb2, 5);
      if (ri > 0) g += `<circle cx="${xc}" cy="${ya}" r="4" fill="${C.line}"/>`;
      const ym = (ya + yb2) / 2;
      const bc = set.couplers[ri] ?? `BC${ri + 1}`;
      g += circle(xc, ym - 30, 7) + text(xc + 14, ym - 26, model.couplerCtA ? `CT ${model.couplerCtA}/1 A` : "CT: to be provided", { size: 10.5, fill: C.muted, anchor: "start" });
      g += rect(xc - 11, ym - 11, 22, 22, C.coupler) + cross(xc, ym);
      g += text(xc + 16, ym + 4, `${bc}  ${model.couplerAcbA ? `EDO ACB ${fmt(model.couplerAcbA)} A` : "ACB: to be provided"}`, { bold: true, size: 11.5, anchor: "start" });
      g += text(xc + 16, ym + 18, "normally open", { size: 10.5, fill: C.muted, anchor: "start" });
    }
  });

  const label = `Single-line diagram of set ${set.index}: ${set.sections.length} transformers of ${fmt(model.ratingKva)} kVA feed ${set.sections.length} bus sections; each feeder shows breaker, CT ratio and description.`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}"><rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>${g}</svg>`;
  return { svg, width, height };
}

/** One line per feeder for the schedule under the drawing: [section, description, type, kW, current A, design A, breaker, CT, group, note]. */
export function feederSchedule(set: SldSet): string[][] {
  return set.sections.flatMap((sec) => sec.feeders.map((f) => [
    sec.name, f.description + (f.standby ? " (standby)" : ""), f.type === "BLOCK" ? "Block" : f.type, f.ratedKw ? fmt(f.ratedKw) : "", fmt(f.currentA),
    f.type === "BLOCK" ? "" : fmt(f.designA), breakerLabel(f.breaker), f.ctPrimaryA ? `${f.ctPrimaryA}/1 A` : "", f.group ?? "", f.note ?? "",
  ]));
}
