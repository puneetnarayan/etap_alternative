import type { DesignBasisSettings } from "./design-basis";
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
const ROWH = 410;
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

/**
 * IEC 60617 style switching symbols, drawn vertically and centred on (cx, cy), 22 high, terminals at cy-11 and cy+11:
 * the open contact (a blade from the lower terminal) is a switch; with a cross at the contact it is a circuit-breaker;
 * with a small arc on the blade it is a contactor. `horizontal` turns it for a conductor that runs left to right.
 */
function switchSymbol(cx: number, cy: number, kind: "breaker" | "contactor", o: { horizontal?: boolean; dash?: string } = {}): string {
  const d = o.dash ?? "";
  let g = line(cx, cy - 11, cx, cy - 5, 1.6, d) + line(cx, cy + 5, cx, cy + 11, 1.6, d);
  g += line(cx, cy + 5, cx - 7, cy - 6, 1.6, d); // the blade, drawn open
  g += line(cx - 3, cy - 5, cx + 3, cy - 5, 1.4, d); // the fixed contact
  if (kind === "breaker") g += cross(cx, cy - 5, 3.6);
  else g += `<path d="M ${cx - 6} ${cy - 1} A 3.5 3.5 0 0 0 ${cx - 6} ${cy + 5.5}" fill="none" stroke="${C.line}" stroke-width="1.3"${d ? ` stroke-dasharray="${d}"` : ""}/>`;
  return o.horizontal ? `<g transform="rotate(-90 ${cx} ${cy})">${g}</g>` : g;
}


/** Relay: IEC rectangle with the measuring symbol I> (overcurrent) and the tag MPR. */
const relaySymbol = (x: number, y: number, dash = "") =>
  rect(x, y, 40, 14, "#FFFFFF", dash) + text(x + 9, y + 10.5, "I>", { size: 8.5, bold: true, fill: C.ink }) + text(x + 27, y + 10.5, "MPR", { size: 8.5, bold: true, fill: C.ink });

function breakerTexts(f: SldFeeder): [string, string] {
  if (f.breaker.kind === "REVIEW") return ["REVIEW", `${fmt(f.designA)} A req.`];
  if (f.type === "BLOCK") return [f.breaker.kind === "EDO ACB" ? "EDO ACB" : "MCCB", `${f.breaker.ratingA} A`];
  const p = f.protection;
  return [`${p.device === "EDO ACB" ? "ACB" : p.device} ${p.releaseCode} ${p.poles}P`, `${f.breaker.ratingA} A`];
}

/** CT label: primary / metering secondary / protection secondary. */
const ctText = (primary: number | undefined, b: DesignBasisSettings) => (primary ? `CT ${primary}/${b.ct.meteringSecondaryA}/${b.ct.protectionSecondaryA}` : "CT: to be provided");

/** Opens the group of one feeder, with an invisible area over it, so that a page can tell which feeder was clicked. */
export const feederStart = (f: SldFeeder, x: number, y: number, w: number, h: number) =>
  `<g ${f.rowNumber ? `data-row="${f.rowNumber}"` : 'data-row="block"'}><rect class="hit" x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="none"/>`;

export interface SldSvg { svg: string; width: number; height: number }

/** The drawing of one set. `standbyOn` also shows the section loading with the standby feeders counted. */
export function renderSetSvg(model: SldModel, set: SldSet, opts: { standbyOn?: boolean } = {}): SldSvg {
  const on = !!opts.standbyOn;
  const maxDrops = Math.max(...set.sections.map((s) => s.feeders.length), 1);
  const busEnd = X0 + maxDrops * SLD_COL + 10;
  const width = busEnd + 300;
  const height = set.sections.length * ROWH + 30 + 70;
  let g = "";

  set.sections.forEach((sec, ri) => {
    const yb = MARGIN_TOP + ri * ROWH + 70;
    const be = X0 + sec.feeders.length * SLD_COL + 10;
    // Supply, transformer, incomer CT and ACB
    g += text(34, yb - 24, "6.6 kV", { size: 10.5, fill: C.muted }) + line(34, yb - 16, 34, yb) + line(34, yb, 82, yb);
    g += circle(96, yb, 15) + circle(116, yb, 15);
    g += text(106, yb - 28, `${sec.name}  ${fmt(model.ratingKva)} kVA`, { bold: true, size: 11.5 }) + text(106, yb + 34, `6.6/${(model.secondaryV / 1000).toFixed(3)} kV`, { size: 10.5, fill: C.muted });
    g += line(131, yb, 206, yb) + circle(178, yb, 7);
    g += text(178, yb - 14, ctText(model.incomerCtA, model.basis), { size: 10.5, fill: C.muted });
    g += switchSymbol(217, yb, "breaker", { horizontal: true });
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
      g += feederStart(f, x - 40, yb + 4, SLD_COL - 2, ROWH - 80);
      const [k1, k2] = breakerTexts(f);
      const dash = f.standby ? "4 2" : "";
      g += line(x, yb, x, yb + 28, 1.6, dash);
      g += switchSymbol(x, yb + 37, "breaker", { dash });
      if (f.breaker.kind === "REVIEW") g += rect(x - 14, yb + 26, 5, 22, C.review);
      g += text(x + 12, yb + 38, k1, { size: 10.5, fill: C.muted, anchor: "start" }) + text(x + 12, yb + 50, k2, { bold: true, size: 11.5, anchor: "start" });
      const block = f.type === "BLOCK";
      const box = (cx: number, top: number, w: number, h: number, label: string, fill: string) =>
        rect(cx - w / 2, top, w, h, fill, dash) + text(cx, top + h / 2 + 3.5, label, { size: 9, bold: true, fill: C.ink });
      // spare run provision: a dashed leg beside the cable leg (no cable connected)
      const leg = (y1: number, y2: number) => line(x, y1, x, y2, 1.6, dash) + line(x + 9, y1 + 3, x + 9, y2 - 3, 1, "3 3");
      let y = yb + 46;
      if (!block) {
        // CT (metering and protection cores) and the relay it feeds
        g += line(x, y, x, yb + 92, 1.6, dash) + circle(x, yb + 86, 6, "none", dash) + text(x + 11, yb + 90, ctText(f.ctPrimaryA, model.basis), { size: 10.5, fill: C.muted, anchor: "start" });
        g += line(x + 5, yb + 90, x + 20, yb + 104, 1, "2 2") + relaySymbol(x + 20, yb + 97, dash);
        y = yb + 92;
      }
      let cy: number;
      if (block) {
        g += line(x, y, x, yb + 84 + 4, 1.6, dash) + rect(x - 13, yb + 88, 26, 26, C.block, "3 2") + text(x, yb + 106, "F", { bold: true, fill: C.ink });
        cy = yb + 101;
      } else if (f.type === "FEEDER") {
        g += leg(y, y + 36) + rect(x - 13, y + 36, 26, 26, C.feeder, dash) + text(x, y + 53, "F", { bold: true, fill: C.ink });
        cy = y + 49;
      } else if (f.type === "VFD") {
        g += leg(y, y + 22) + box(x, y + 22, 34, 22, "VFD", C.vfd) + line(x, y + 44, x, y + 72, 1.6, dash);
        g += circle(x, y + 86, 14, C.dol, dash) + text(x, y + 90, "M", { bold: true, size: 12, fill: C.ink });
        cy = y + 86;
      } else {
        const st = f.starter ?? "DOL";
        g += line(x, y, x, y + 10, 1.6, dash) + (st === "Star-delta" ? box(x, y + 10, 34, 16, "Y-D", C.mccb) : st === "Soft starter" ? box(x, y + 10, 26, 16, "SS", C.vfd) : switchSymbol(x, y + 18, "contactor", { dash }) + text(x - 13, y + 22, "KM", { size: 8.5, bold: true, fill: C.ink, anchor: "end" }));
        g += leg(y + 26, y + 60) + circle(x, y + 74, 14, C.dol, dash) + text(x, y + 78, "M", { bold: true, size: 12, fill: C.ink });
        cy = y + 74;
      }
      let ty = cy + (f.type === "FEEDER" || block ? 30 : 30);
      if (f.tag) { g += text(x, ty, f.tag, { size: 10.5, bold: true }); ty += 12; }
      for (const l of wrap(f.description)) { g += text(x, ty, l); ty += 12; }
      if (block) {
        const [a, b] = (f.note ?? "").split(", ");
        g += text(x, ty + 2, a, { size: 10.5, fill: C.muted }) + text(x, ty + 14, b ?? "", { size: 10.5, fill: C.muted });
      } else {
        let yy = ty + 2;
        g += text(x, yy, `${f.ratedKw ? `${fmt(f.ratedKw)} kW - ` : ""}${fmt(f.currentA)} A`, { size: 10.5, fill: C.muted }); yy += 12;
        const off = on && !f.standby && !!f.replacedBy;
        if (f.standby && !on) { g += text(x, yy, "STANDBY", { size: 9.5, fill: C.over, bold: true }) + text(x, yy + 11, "not counted", { size: 9.5, fill: C.over, bold: true }); yy += 23; }
        else { g += text(x, yy, f.standby ? `STANDBY ${fmt(f.standbyKva)} kVA` : off ? "OFF: standby ON" : `${fmt(f.kva)} kVA`, { size: f.standby || off ? 9.5 : 10.5, fill: f.standby || off ? C.over : C.muted, bold: f.standby || off }); yy += 12; }
        if (f.standby && f.replaces) { g += text(x, yy, "replaces", { size: 9, fill: C.muted }) + text(x, yy + 11, f.replaces.length > 17 ? `${f.replaces.slice(0, 16)}.` : f.replaces, { size: 9, fill: C.muted }); yy += 22; }
        g += text(x, yy, f.type === "FEEDER" ? "3.5C Al XLPE" : "3C Al XLPE", { size: 8.5, fill: C.muted });
        g += text(x, yy + 10, `+${model.basis.spareRuns} spare run`, { size: 8.5, fill: C.muted });
      }
      g += "</g>";
    });
    // Bus coupler to the next section, on a riser at the right
    if (ri < set.sections.length - 1) {
      const xc = busEnd + 70;
      const ya = yb;
      const yb2 = yb + ROWH;
      const next = X0 + set.sections[ri + 1].feeders.length * SLD_COL + 10;
      const ymid = (ya + yb2) / 2;
      g += line(be, ya, xc, ya, 5) + line(xc, ya, xc, ymid - 11) + line(xc, ymid + 11, xc, yb2) + line(xc, yb2, next, yb2, 5);
      if (ri > 0) g += `<circle cx="${xc}" cy="${ya}" r="4" fill="${C.line}"/>`;
      const ym = (ya + yb2) / 2;
      const bc = set.couplers[ri] ?? `BC${ri + 1}`;
      g += circle(xc, ym - 30, 7) + text(xc + 14, ym - 26, ctText(model.couplerCtA, model.basis), { size: 10.5, fill: C.muted, anchor: "start" });
      g += switchSymbol(xc, ym, "breaker");
      g += text(xc + 16, ym + 4, `${bc}  ${model.couplerAcbA ? `EDO ACB ${fmt(model.couplerAcbA)} A` : "ACB: to be provided"}`, { bold: true, size: 11.5, anchor: "start" });
      g += text(xc + 16, ym + 18, "normally open", { size: 10.5, fill: C.muted, anchor: "start" });
    }
  });

  const ly = height - 88;
  const legend = [
    `TM = thermal-magnetic release (motors: MPCB below ${model.basis.thermalMagneticMccbFromKw} kW${model.basis.mpcbMaxA ? ` up to ${model.basis.mpcbMaxA} A` : ""}, MCCB ${model.basis.thermalMagneticMccbFromKw} kW and above, ${model.basis.motorPoles}P); LSIG = electronic release (feeders, VFD input and ACBs; LSIG settings, Icu and Ics: pending fault data).`,
    `CT primary/${model.basis.ct.meteringSecondaryA}/${model.basis.ct.protectionSecondaryA} A = metering (class ${model.basis.ct.meteringClass}) / protection (class ${model.basis.ct.protectionClass}); MPR = motor protection relay on PROFINET (on VFD feeders and other feeders it only measures current and sends it to the PLC); KM = contactor; Y-D = star-delta; SS = soft starter.`,
    "Symbols (IEC 60617 style): circuit-breaker = switch with a cross; contactor (KM) = switch with an arc; CT = circle on the conductor; relay = rectangle, I> overcurrent measuring (MPR); M = motor; two circles = transformer.",
    "Dashed line beside a cable leg = spare run provision in the outgoing panel (no cable connected). Cable sizes: to be sized.",
  ];
  legend.forEach((t, i) => { g += text(34, ly + i * 13, t, { size: 9.5, fill: C.muted, anchor: "start" }); });
  const label = `Single-line diagram of set ${set.index}: ${set.sections.length} transformers of ${fmt(model.ratingKva)} kVA feed ${set.sections.length} bus sections; each feeder shows breaker, CT ratio and description.`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}"><rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>${g}</svg>`;
  return { svg, width, height };
}

/**
 * One line per feeder for the schedule under the drawing: [section, tag, description, type, starter, kW, current A, design A,
 * device and release, poles, breaker, CT ratio, relay, starting current, duty group, note].
 */
export function feederSchedule(set: SldSet): string[][] {
  return set.sections.flatMap((sec) => sec.feeders.map((f) => {
    const block = f.type === "BLOCK";
    return [
      sec.name, f.tag ?? "", f.description + (f.standby ? " (standby)" : ""), block ? "Block" : f.type, f.starter ?? "", f.ratedKw ? fmt(f.ratedKw) : "", fmt(f.currentA),
      block ? "" : fmt(f.designA), block ? "" : `${f.protection.device} ${f.protection.release}`.trim(), block ? "" : `${f.protection.poles}P`, breakerLabel(f.breaker),
      f.protection.ctRatio ? `${f.protection.ctRatio} A` : block ? "" : "to be defined", block ? "" : `${f.protection.relay}: ${f.protection.relayUse}`,
      f.starting ? `${fmt(f.starting.a)} A (${f.starting.multiple}x)` : "", f.group ?? "", [f.note, f.protection.note].filter(Boolean).join("; "),
    ];
  }));
}

/** The SVG as a standalone file (XML declaration first). */
export const svgFileText = (svg: string) => `<?xml version="1.0" encoding="UTF-8"?>\n${svg}\n`;

/** PNG scale for a drawing: 2x (high resolution) unless that would pass 16000 pixels on a side (canvas limits); never below 1. */
export function pngScale(width: number, height: number, wanted = 2, maxSide = 16000): number {
  return Math.max(1, Math.min(wanted, maxSide / Math.max(width, height)));
}
