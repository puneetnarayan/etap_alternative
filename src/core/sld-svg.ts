import type { DesignBasisSettings } from "./design-basis";
import { breakerLabel } from "./mcc-breaker";
import { textLines, trafoText, type SldFeeder, type SldModel, type SldSet } from "./sld";
import { notesFor } from "./equipment-show";
import { circle, fmt, line, rect, relaySymbol, sheet, SLD_COLORS, switchSymbol, text, wrap } from "./svg-parts";

/**
 * Draws one set of an SLD model as a self-contained SVG string (literal colours and a standard font, so the same
 * drawing is used on screen and in the PDF). Every text is escaped. Only plain Latin-1 characters are used, because the
 * PDF fonts have no others.
 */

export { SLD_COLORS };
const C = SLD_COLORS;
export const SLD_COL = 96;
const X0 = 270;
const ROWH = 410;
const MARGIN_TOP = 24;

function breakerTexts(f: SldFeeder): [string, string] {
  if (f.breaker.kind === "REVIEW") return ["REVIEW", `${fmt(f.designA)} A req.`];
  if (f.type === "BLOCK") return [f.breaker.kind === "EDO ACB" ? "EDO ACB" : "MCCB", `${f.breaker.ratingA} A`];
  const p = f.protection;
  return [`${p.device === "EDO ACB" ? "ACB" : p.device} ${p.releaseCode} ${p.poles}P`, `${f.breaker.ratingA} A`];
}

/** CT label: primary / metering secondary / protection secondary. */
const ctText = (primary: number | undefined, b: DesignBasisSettings) => (primary ? `CT ${primary}/${b.ct.meteringSecondaryA}/${b.ct.protectionSecondaryA}` : "CT: TBD");

/** Opens the group of one feeder, with an invisible area over it, so that a page can tell which feeder was clicked. */
export const feederStart = (f: SldFeeder, x: number, y: number, w: number, h: number) =>
  `<g ${f.rowNumber ? `data-row="${f.rowNumber}"` : 'data-row="block"'}><rect class="hit" x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="none"/>`;

export interface SldSvg { svg: string; width: number; height: number }

/** The drawing of one set. `standbyOn` also shows the section loading with the standby feeders counted. */
export function renderSetSvg(model: SldModel, set: SldSet, opts: { standbyOn?: boolean } = {}): SldSvg {
  const on = !!opts.standbyOn;
  const more = (f: SldFeeder) => notesFor(model.equipNotes, f.tag, f.description).flatMap((t) => textLines(t, 17, 3));
  const rowH = ROWH + 11 * Math.max(0, ...set.sections.flatMap((s) => s.feeders.map((f) => more(f).length)));
  const maxDrops = Math.max(...set.sections.map((s) => s.feeders.length), 1);
  const busEnd = X0 + maxDrops * SLD_COL + 10;
  const width = busEnd + 300;
  const legend = [
    `TM = thermal-magnetic release (motors: MPCB below ${model.basis.thermalMagneticMccbFromKw} kW${model.basis.mpcbMaxA ? ` up to ${model.basis.mpcbMaxA} A` : ""}, MCCB ${model.basis.thermalMagneticMccbFromKw} kW and above, ${model.basis.motorPoles}P); LSIG = electronic release (feeders, VFD input and ACBs; LSIG settings, Icu and Ics: pending fault data).`,
    `CT primary/${model.basis.ct.meteringSecondaryA}/${model.basis.ct.protectionSecondaryA} A = metering (class ${model.basis.ct.meteringClass}) / protection (class ${model.basis.ct.protectionClass}); TBD = to be defined (the CT list starts at 100 A); MPR = motor protection relay on PROFINET (on VFD feeders and other feeders it only measures current and sends it to the PLC); KM = contactor; Y-D = star-delta; SS = soft starter.`,
    "Symbols (IEC 60617 style): circuit-breaker = switch with a cross; contactor (KM) = switch with an arc; CT = circle on the conductor; relay = rectangle, I> overcurrent measuring (MPR); M = motor; two circles = transformer.",
    "Dashed line beside a cable leg = spare run provision in the outgoing panel (no cable connected). Cable sizes: to be sized.",
    "Ethernet (PROFINET): the MPRs are on the relay switches; the incomer and bus coupler ACBs and the MFMs are on separate switches. MFM: one per incomer and one per outgoing feeder, not drawn.",
  ].flatMap((t) => wrap(t, Math.floor((width - 68) / 4.9), 20));
  const extra = (legend.length - 5) * 13, height = set.sections.length * rowH + 30 + 70 + extra;
  let g = "";

  set.sections.forEach((sec, ri) => {
    const yb = MARGIN_TOP + ri * rowH + 70;
    const be = X0 + sec.feeders.length * SLD_COL + 10;
    // Supply, transformer, incomer CT and ACB
    g += text(34, yb - 24, "6.6 kV", { size: 10.5, fill: C.muted }) + line(34, yb - 16, 34, yb) + line(34, yb, 82, yb);
    g += circle(96, yb, 15) + circle(116, yb, 15);
    g += text(106, yb - 28, `${sec.name}  ${fmt(model.ratingKva)} kVA`, { bold: true, size: 11.5 });
    const tr = trafoText(model, sec.name);
    if (tr.tag) g += text(106, yb - 42, textLines(tr.tag, 20, 1)[0], { bold: true, size: 11.5 });
    [...textLines(tr.ratio, 20, 2), ...textLines(tr.vector, 20, 1), ...(tr.z ? textLines(`Z = ${tr.z} %`, 20, 1) : []), ...textLines(tr.make, 20, 2), ...textLines(tr.remarks, 20, 5)]
      .forEach((t, k) => { g += text(106, yb + 34 + k * 13, t, { size: 10.5, fill: C.muted }); });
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
      g += feederStart(f, x - 40, yb + 4, SLD_COL - 2, rowH - 80);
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
      {
        // CT (metering and protection cores) and the relay it feeds
        g += line(x, y, x, yb + 92, 1.6, dash) + circle(x, yb + 86, 6, "none", dash) + text(x + 11, yb + 90, ctText(f.ctPrimaryA, model.basis), { size: 10.5, fill: C.muted, anchor: "start" });
        g += line(x + 5, yb + 90, x + 20, yb + 104, 1, "2 2") + relaySymbol(x + 20, yb + 97, dash);
        y = yb + 92;
      }
      let cy: number;
      if (block) {
        g += line(x, y, x, yb + 116, 1.6, dash) + rect(x - 13, yb + 116, 26, 26, C.block, "3 2") + text(x, yb + 134, "F", { bold: true, fill: C.ink });
        cy = yb + 129;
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
        g += text(x, ty + 2, a, { size: 10.5, fill: C.muted }) + text(x, ty + 14, b ?? "", { size: 10.5, fill: C.muted }) + text(x, ty + 26, `${f.listed ?? 1} CT + MPR`, { size: 10.5, fill: C.muted });
      } else {
        let yy = ty + 2;
        g += text(x, yy, `${f.ratedKw ? `${fmt(f.ratedKw)} kW - ` : ""}${fmt(f.currentA)} A`, { size: 10.5, fill: C.muted }); yy += 12;
        const off = on && !f.standby && !!f.replacedBy;
        if (f.standby && !on) { g += text(x, yy, "STANDBY", { size: 9.5, fill: C.over, bold: true }) + text(x, yy + 11, "not counted", { size: 9.5, fill: C.over, bold: true }); yy += 23; }
        else { g += text(x, yy, f.standby ? `STANDBY ${fmt(f.standbyKva)} kVA` : off ? "OFF: standby ON" : `${fmt(f.kva)} kVA`, { size: f.standby || off ? 9.5 : 10.5, fill: f.standby || off ? C.over : C.muted, bold: f.standby || off }); yy += 12; }
        if (f.standby && f.replaces) { g += text(x, yy, "replaces", { size: 9, fill: C.muted }) + text(x, yy + 11, f.replaces.length > 17 ? `${f.replaces.slice(0, 16)}.` : f.replaces, { size: 9, fill: C.muted }); yy += 22; }
        g += text(x, yy, f.type === "FEEDER" ? "3.5C Al XLPE" : "3C Al XLPE", { size: 8.5, fill: C.muted });
        g += text(x, yy + 10, `+${model.basis.spareRuns} spare run`, { size: 8.5, fill: C.muted });
        more(f).forEach((t, k) => { g += text(x, yy + 23 + k * 11, t, { size: 9.5 }); });
      }
      g += "</g>";
    });
    // Bus coupler to the next section, on a riser at the right
    if (ri < set.sections.length - 1) {
      const xc = busEnd + 70;
      const ya = yb;
      const yb2 = yb + rowH;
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

  const ly = height - 88 - extra;
  legend.forEach((t, i) => { g += text(34, ly + i * 13, t, { size: 9.5, fill: C.muted, anchor: "start" }); });
  const label = `Single-line diagram of set ${set.index}: ${set.sections.length} transformers of ${fmt(model.ratingKva)} kVA feed ${set.sections.length} bus sections; each feeder shows breaker, CT ratio and description.`;
  const n = model.equipNotes, v = model.voltageV;
  return sheet(width, height, label, g, n && [n.panel, ...set.sections.map((s) => n[`@in|${v}|${s.name}`]), ...set.couplers.map((c) => n[`@bc|${v}|${c}`])].flatMap((x) => x ?? []));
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
      f.protection.ctRatio ? `${f.protection.ctRatio} A` : "to be defined", `${f.protection.relay}: ${f.protection.relayUse}`,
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
