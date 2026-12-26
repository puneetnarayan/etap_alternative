import type { ImccDesign, LoadResult, SwitchState } from "./imcc";
import { DEFAULT_DESIGN_BASIS, type DesignBasisSettings } from "./design-basis";
import { feederMetering, imccNetwork, networkText } from "./imcc-network";
import { notesFor, type DrawNotes } from "./equipment-show";
import { textLines } from "./sld";
import { circle, fmt, line, rect, relaySymbol, sheet, SLD_COLORS as C, switchSymbol, text, wrap } from "./svg-parts";

/**
 * Single-line diagram of one IMCC, in panel order: Incomer 1 (main supply) at the left end | every feeder of the list | bus coupler |
 * Incomer 2 (alternate supply) at the right end. Normal state: both incomers ON, bus coupler OFF, so Incomer 2 waits without load at the
 * coupler. Every feeder has a CT and an MPR (imcc-network.ts). No cables, because there is no IMCC rule for them yet.
 */
const COL = 84, X0 = 150, YB = 176, SRC = 34;

export function renderImccSvg(imcc: ImccDesign, o: { voltageV: number; basis?: DesignBasisSettings; notes?: DrawNotes }): { svg: string; width: number; height: number } {
  const loads = imcc.bus.loads, n = Math.max(loads.length, 1);
  const load = imcc.loading === undefined ? "" : `, ${(imcc.loading * 100).toFixed(1)} % of the incomer rating (limit ${(imcc.loadingLimit * 100).toFixed(0)} %)`;
  const summary = `Working ${fmt(imcc.bus.workingKva)} kVA, ${fmt(imcc.bus.workingA)} A; design ${fmt(imcc.bus.designA)} A${load}`;
  const x1 = 84, first = X0 + 40, end = Math.max(first + (n - 1) * COL + 52, first - 14 + Math.ceil(summary.length * 5.7)); // end of the main bus: never before the text above it
  const xc = end + 60, x2 = xc + 130, width = x2 + 150;
  const basis = o.basis ?? DEFAULT_DESIGN_BASIS;
  const lines = Math.max(1, ...loads.map((l) => wrap(l.load.description, 12, 8).length));
  const more = Math.max(0, ...loads.map((l) => moreOf(l, o.notes).length));
  const legend = [
    "Interlock: Incomer 1 and the bus coupler are never ON together. Incomer 1 unhealthy: Incomer 1 OFF, then bus coupler ON; Incomer 2 carries the whole IMCC.",
    "F01, F02 ... = feeder position in the panel. KM = contactor (RDOL: two, forward and reverse); SS = soft starter; M = motor; F = feeder. Dashed = standby or spare, not counted in the load.",
    `CT primary/${basis.ct.meteringSecondaryA}/${basis.ct.protectionSecondaryA} A = metering / protection, indicative primary from the breaker rating; TBD = to be defined (the CT list starts at 100 A). MPR = motor protection relay (motor feeders: protection and current to PLC; VFD and other feeders: current only).`,
    networkText(imccNetwork(imcc, basis)),
    "Preliminary - not for construction. Cables, CTs of the incomers and bus coupler, and fault level are not covered.",
  ].flatMap((t) => wrap(t, Math.floor((width - 48) / 4.9), 20));
  const height = YB + 276 + lines * 12 + 97 + more * 11 + (legend.length - 5) * 13;
  const acb = imcc.incomer1.ratingA ? `EDO ACB ${fmt(imcc.incomer1.ratingA)} A` : "ACB: to be provided";
  const state = (x: number, y: number, s: SwitchState) => text(x, y, `Normally ${s}`, { size: 11, bold: true, anchor: "start", fill: s === "ON" ? C.ok : C.over });
  const incomer = (x: number, no: 1 | 2) =>
    text(x + 14, SRC + 2, no === 1 ? "Main supply" : "Alternate supply", { size: 11, bold: true, anchor: "start" }) + text(x + 14, SRC + 16, "from the PMCC", { size: 10, fill: C.muted, anchor: "start" })
    + `<path d="M ${x - 6} ${SRC - 2} L ${x + 6} ${SRC - 2} L ${x} ${SRC + 10} Z" fill="${C.line}"/>`
    + line(x, SRC + 8, x, 85) + switchSymbol(x, 96, "breaker") + line(x, 107, x, YB)
    + text(x + 14, 84, `Incomer ${no}`, { size: 12, bold: true, anchor: "start" }) + text(x + 14, 98, acb, { size: 11, anchor: "start" }) + state(x + 14, 112, "ON");

  let g = incomer(x1, 1);
  // Main bus from Incomer 1 to the coupler; the piece after the coupler belongs to Incomer 2
  g += line(x1 - 24, YB, end, YB, 5) + line(end, YB, xc - 11, YB) + switchSymbol(xc, YB, "breaker", { horizontal: true }) + line(xc + 11, YB, x2 - 30, YB) + line(x2 - 30, YB, x2 + 24, YB, 5);
  g += text(xc, YB - 44, "Bus coupler", { size: 12, bold: true }) + text(xc, YB - 30, acb, { size: 11 }) + text(xc, YB - 16, "Normally OFF", { size: 11, bold: true, fill: C.over });
  g += incomer(x2, 2) + text(x2 + 30, YB + 4, "no load", { size: 10, fill: C.muted, anchor: "start" });
  g += text(first - 14, YB - 26, `${imcc.tag}, ${fmt(o.voltageV)} V`, { size: 14, bold: true, anchor: "start" });
  g += text(first - 14, YB - 11, summary, { size: 11, anchor: "start", fill: imcc.loading !== undefined && imcc.loading > imcc.loadingLimit + 1e-9 ? C.over : C.text });

  loads.forEach((l, i) => { g += feeder(l, first + i * COL, i + 1, height - (legend.length - 5) * 13, basis, moreOf(l, o.notes)); });
  if (loads.length === 0) g += text(first, YB + 40, "No loads", { anchor: "start", fill: C.muted });

  legend.forEach((t, i) => { g += text(24, height - 68 - (legend.length - 5) * 13 + i * 13, t, { size: 9.5, fill: C.muted, anchor: "start" }); });
  const label = `Single-line diagram of ${imcc.tag}: Incomer 1 at the left, ${loads.length} feeders, bus coupler and Incomer 2 at the right.`;
  const typed = o.notes, x = imcc.index;
  return sheet(width, height, label, g, typed && [`panel|${x}`, `@in|${x}|1`, `@in|${x}|2`, `@bc|${x}`].flatMap((k) => typed[k] ?? []));
}

const moreOf = (l: LoadResult, n?: DrawNotes) => notesFor(n, l.load.tag, l.load.description).flatMap((t) => textLines(t, 15, 3));
function feeder(r: LoadResult, x: number, no: number, height: number, basis: DesignBasisSettings, more: string[]): string {
  const l = r.load, spare = l.status === "SP", standby = l.status === "S", dash = spare || standby ? "4 2" : "";
  let g = `<g data-row="${l.srcRow ?? "none"}"><rect class="hit" x="${x - 30}" y="${YB + 4}" width="${COL - 2}" height="${height - YB - 90}" fill="none" stroke="none"/>`;
  const b = r.breaker, y = YB;
  g += line(x, y, x, y + 28, 1.6, dash) + switchSymbol(x, y + 39, "breaker", { dash });
  g += text(x + 11, y + 20, `F${String(no).padStart(2, "0")}`, { size: 10.5, bold: true, anchor: "start" });
  if (b?.kind === "REVIEW") g += text(x + 11, y + 40, "REVIEW", { size: 10.5, bold: true, anchor: "start", fill: C.over });
  else if (b?.ratingA) g += text(x + 11, y + 36, b.kind === "EDO ACB" ? "ACB" : b.kind, { size: 10, anchor: "start", fill: C.muted }) + text(x + 11, y + 48, `${fmt(b.ratingA)} A`, { size: 11, bold: true, anchor: "start" });
  else g += text(x + 11, y + 40, spare ? "" : "no rating", { size: 10, anchor: "start", fill: C.over });

  // CT and the relay it feeds
  g += line(x, y + 50, x, y + 90, 1.6, dash) + circle(x, y + 66, 6, "none", dash) + text(x + 11, y + 68, feederMetering(r, basis).ctText, { size: 9.5, fill: C.muted, anchor: "start" });
  g += line(x + 5, y + 70, x + 12, y + 80, 1, "2 2") + relaySymbol(x + 12, y + 74, dash);
  const m = l.method, y1 = y + 90, bottom = y + 190;
  const motor = (from: number) => line(x, from, x, bottom - 14, 1.6, dash) + circle(x, bottom, 14, C.dol, dash) + text(x, bottom + 4, "M", { size: 12, bold: true, fill: C.ink });
  const box = (t: string, fill: string) => line(x, y1, x, y1 + 16, 1.6, dash) + rect(x - 17, y1 + 16, 34, 20, fill, dash) + text(x, y1 + 30, t, { size: 9, bold: true, fill: C.ink });
  if (m === "DOL" || m === "RDOL") {
    g += line(x, y1, x, y1 + 14, 1.6, dash);
    if (m === "DOL") g += switchSymbol(x, y1 + 25, "contactor", { dash }) + text(x + 9, y1 + 29, "KM", { size: 9, bold: true, anchor: "start" });
    else {
      g += line(x - 11, y1 + 14, x + 11, y1 + 14, 1.6, dash) + switchSymbol(x - 11, y1 + 25, "contactor", { dash }) + switchSymbol(x + 11, y1 + 25, "contactor", { dash }) + line(x - 11, y1 + 36, x + 11, y1 + 36, 1.6, dash);
      g += text(x + 17, y1 + 29, "KM1/2", { size: 9, bold: true, anchor: "start" });
    }
    g += motor(y1 + 36);
  } else if (m === "VFD") g += box("VFD", C.vfd) + motor(y1 + 36);
  else if (m === "SS") g += box("SS", C.vfd) + motor(y1 + 36);
  else g += line(x, y1, x, bottom - 13, 1.6, dash) + rect(x - 13, bottom - 13, 26, 26, C.feeder, dash) + text(x, bottom + 4, "F", { size: 12, bold: true, fill: C.ink });

  let ty = bottom + 30;
  const put = (t: string, o: Parameters<typeof text>[3] = {}) => { g += text(x, ty, t, { size: 10.5, ...o }); ty += 12; };
  put(`${[l.kw ? `${l.kw} kW` : "", r.usedA === undefined ? "" : `${r.usedA < 10 ? r.usedA.toFixed(1) : fmt(r.usedA)} A`].filter(Boolean).join(" - ") || "no rating"}`, { bold: true });
  put(m ?? "type ?", { size: 10, fill: m ? C.muted : C.over });
  if (standby) put("STANDBY", { size: 9.5, bold: true, fill: C.over });
  if (spare) put("SPARE", { size: 9.5, bold: true, fill: C.over });
  for (const t of wrap(l.description, 12, 8)) put(t, { size: 11 });
  ty += 2;
  for (const t of more) { g += text(x, ty, t, { size: 9.5 }); ty += 11; }
  return `${g}</g>`;
}
