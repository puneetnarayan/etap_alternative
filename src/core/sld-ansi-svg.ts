import { notesFor } from "./equipment-show";
import { sheet } from "./svg-parts";
import { feederStart, renderSetSvg, type SldSvg } from "./sld-svg";
import { textLines, trafoText, type SldFeeder, type SldModel, type SldSet } from "./sld";

/**
 * Second drawing style of the SLD (docs/sld.md, "Second style"): vertical layout with the HV side, ANSI/IEEE style symbols and
 * device numbers, after a reference drawing given by the user. Same model and same LV figures as the first style.
 * Only plain Latin-1 characters are used (PDF fonts), every text is escaped.
 */

export type SldStyle = "iec" | "ansi";
export const SLD_STYLES: { key: SldStyle; label: string; title: string }[] = [
  { key: "iec", label: "Style 1: IEC symbols", title: "The LV side of each set, one bus section under the other, IEC 60617 style symbols" },
  { key: "ansi", label: "Style 2: HV side and relays", title: "Vertical layout from the HV bus to the loads, ANSI/IEEE style symbols, with the transformer protection" },
];
export const isSldStyle = (v: unknown): v is SldStyle => v === "iec" || v === "ansi";

/** Values of the second style that the project data does not hold. Free text from the user; blank is drawn as "TBP" (to be provided). Drawing only: no calculation reads them. */
export interface HvData {
  hvBusA: string; hvBusKa: string; hvCbA: string; ctOcA: string; ctEfA: string; ctTrA: string;
  hvCable: string; hvCableM: string; isolatorA: string; zPct: string; lvBusA: string; lvBusKa: string;
}
export const HV_FIELDS: { key: keyof HvData; label: string; max: number }[] = [
  { key: "hvBusA", label: "HV bus rating (A)", max: 8 }, { key: "hvBusKa", label: "HV bus fault rating (kA)", max: 8 },
  { key: "hvCbA", label: "HV breaker (A)", max: 8 }, { key: "ctOcA", label: "HV CT for 50/51, primary (A)", max: 8 },
  { key: "ctEfA", label: "HV CT for 50G, primary (A)", max: 8 }, { key: "ctTrA", label: "HV CT at transformer, primary (A)", max: 8 },
  { key: "hvCable", label: "HV cable", max: 22 }, { key: "hvCableM", label: "HV cable length (m)", max: 8 },
  { key: "isolatorA", label: "Isolator (A)", max: 8 }, { key: "zPct", label: "Transformer impedance (%)", max: 8 },
  { key: "lvBusA", label: "LV bus rating (A)", max: 8 }, { key: "lvBusKa", label: "LV bus fault rating (kA)", max: 8 },
];
export const EMPTY_HV_DATA = Object.fromEntries(HV_FIELDS.map((f) => [f.key, ""])) as unknown as HvData;

/** Stored or typed values: known fields only, text only, cut to the length that fits the drawing. */
export function sanitizeHvData(v: unknown): HvData {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return Object.fromEntries(HV_FIELDS.map((f) => [f.key, typeof o[f.key] === "string" ? (o[f.key] as string).slice(0, f.max) : ""])) as unknown as HvData;
}

export interface DrawOptions {
  standbyOn?: boolean; style?: SldStyle; hv?: HvData;
  /** Second style only: draw one transformer of the set (index in `set.sections`), for a larger print. */
  section?: number;
}

/** The drawing of one set in the chosen style. */
export const drawSet = (model: SldModel, set: SldSet, o: DrawOptions = {}): SldSvg => (o.style === "ansi" ? renderSetAnsiSvg(model, set, o) : renderSetSvg(model, set, o));

const G = "#2fb82f"; // conductors
const M = "#b000b0"; // equipment
const B = "#2430b8"; // CTs and relays
const R = "#d0343a"; // trip lines, warnings
const K = "#111111";
const OK = "#1E7B34";
const COL = 112; // feeder pitch
const MIN_W = 560;
const GAP = 110; // between bus sections (bus coupler)
const HV = 90;
const LV = 850;
const TBP = "TBP";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const line = (x1: number, y1: number, x2: number, y2: number, c = G, w = 1.6, dash = "") => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
const path = (d: string, c = K, w = 1.6, fill = "none", dash = "") => `<path d="${d}" fill="${fill}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
const text = (x: number, y: number, s: string, o: { a?: "start" | "middle" | "end"; s?: number; c?: string; b?: boolean } = {}) =>
  `<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${o.s ?? 13}" text-anchor="${o.a ?? "start"}" fill="${o.c ?? K}"${o.b ? ' font-weight="bold"' : ""}>${esc(s)}</text>`;
const dot = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="4" fill="${M}"/>`;
const circle = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" stroke="${c}" stroke-width="1.7"/>`;
const breaker = (x: number, y: number) => `<rect x="${x - 11}" y="${y - 11}" width="22" height="22" fill="#ffffff" stroke="${M}" stroke-width="1.8"/>`;
/** Double arrow of a draw-out breaker. */
const drawOut = (x: number, y: number, up: boolean) => {
  const k = up ? 1 : -1;
  return path(`M${x - 8} ${y + 4 * k} L${x} ${y - 4 * k} L${x + 8} ${y + 4 * k} M${x - 8} ${y + 10 * k} L${x} ${y + 2 * k} L${x + 8} ${y + 10 * k}`, M);
};
const ct = (x: number, y: number) => path(`M${x + 6} ${y - 12} A6 6 0 0 0 ${x + 6} ${y} A6 6 0 0 0 ${x + 6} ${y + 12}`, B, 1.8);
const relay = (x: number, y: number, t: string, r = 16) => circle(x, y, r, B) + (t === "50/51"
  ? text(x, y - 3, "50", { a: "middle", s: 11 }) + line(x - 9, y, x + 9, y, K, 1) + text(x, y + 11, "51", { a: "middle", s: 11 })
  : text(x, y + 4, t, { a: "middle", s: t.length > 2 ? 10.5 : 12 }));
const arrowLeft = (x: number, y: number) => path(`M${x + 5} ${y - 5}L${x - 5} ${y}L${x + 5} ${y + 5}Z`, G, 1.2, "#ffffff");
const arrowUp = (x: number, y: number) => path(`M${x - 5} ${y + 5}L${x} ${y - 5}L${x + 5} ${y + 5}Z`, G, 1.2, "#ffffff");

/** Words in lines of at most `n` characters, at most three lines (a cut text ends with a dot, as in the first style). */
function wrap(s: string, n = 15): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(/\s+/).filter(Boolean).flatMap((x) => (x.length > n ? x.match(new RegExp(`.{1,${n}}`, "g"))! : [x]))) {
    if ((cur ? `${cur} ${w}` : w).length <= n) cur = cur ? `${cur} ${w}` : w;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out.length > 3 ? [out[0], out[1], `${out[2].slice(0, n - 1)}.`] : out;
}

/** HV breaker, CTs, relays, cable, isolator, transformer and incomer ACB of one transformer, from the HV bus to the LV bus. */
function branch(m: SldModel, name: string, b: number, h: HvData): string {
  const v = (s: string) => s.trim() || TBP;
  const ratio = (s: string) => `${v(s)}/1 A`;
  const lab = (y: number, s: string, bold = false, dx = 16) => text(b - dx, y, s, { a: "end", b: bold });
  const r1 = b + 105, r2 = r1 + 37, e = b + 225, y0 = HV + 70;
  const D = "7 4";
  let g = dot(b, HV) + line(b, HV, b, 400) + drawOut(b, HV + 32, true) + drawOut(b, HV + 108, false) + breaker(b, y0) + lab(y0 + 5, `HV CB  ${v(h.hvCbA)} A`, false, 20);
  g += line(b, 235, r1, 235, B) + ct(b, 235) + lab(239, ratio(h.ctOcA)) + path(`M${b} 305 H${r1} V283`, B) + ct(b, 305) + lab(309, ratio(h.ctEfA));
  g += path(`M${b - 7} 352 h14 a7 9 0 0 1 -14 0 Z`, K, 1.5, "#ffffff") + lab(352, h.hvCable.trim() || `HV cable ${TBP}`) + lab(368, `(${v(h.hvCableM)} m)`);
  g += line(b - 14, 408, b, 437) + circle(b, 402, 3, M) + circle(b, 440, 3, M) + text(b + 14, 425, `Isolator  ${v(h.isolatorA)} A`);
  // Transformer: two rows of windings; delta and earthed star as in the reference drawing
  g += line(b, 443, b, 553) + line(b, 490, r1, 490, B) + ct(b, 490) + lab(494, ratio(h.ctTrA));
  g += path([0, 1, 2].map((i) => `M${b - 24 + i * 16} 561 a8 8 0 0 1 16 0`).join(" "), M, 2) + path([0, 1, 2].map((i) => `M${b - 24 + i * 16} 571 a8 8 0 0 0 16 0`).join(" "), M, 2);
  const tr = trafoText(m, name), z = tr.z || h.zPct.trim();
  if (tr.deltaStar) g += path(`M${b + 40} 535 l7 12 h-14 Z`) + path(`M${b + 40} 598 v-8 l-7 -7 M${b + 40} 590 l7 -7 M${b + 47} 590 h12 v8 M${b + 53} 598 h12 M${b + 55} 601 h8 M${b + 57} 604 h4`, K, 1.4);
  g += lab(552, `${name}  ${fmt(m.ratingKva)} kVA`, true, 34) + lab(570, textLines(tr.ratio, 23, 1)[0], false, 34) + lab(588, textLines(`Z% = ${v(z)}`, 23, 1)[0], false, 34);
  if (tr.tag) g += lab(534, textLines(tr.tag, 21, 1)[0], true, 34);
  [tr.vector, tr.make, tr.remarks].filter(Boolean).forEach((t, k) => { g += lab(604 + k * 16, textLines(t, 23, 1)[0], false, 34); });
  // LV side: CT, incomer ACB
  const s2 = `${m.basis.ct.meteringSecondaryA}/${m.basis.ct.protectionSecondaryA}`;
  g += line(b, 579, b, LV) + line(b, 650, r1, 650, B) + ct(b, 650) + lab(654, m.incomerCtA ? `${m.incomerCtA}/${s2} A` : `CT ${TBP}`);
  g += drawOut(b, 712, true) + drawOut(b, 788, false) + breaker(b, 750) + lab(746, "INCOMER ACB", true, 20) + lab(763, m.incomerAcbA ? `${fmt(m.incomerAcbA)} A EDO` : TBP, false, 20) + dot(b, LV);
  // Trip lines, then the relays on top of them
  g += path(`M${r2 + 16} 490 H${e} M${r1 + 16} 570 H${e} M${r2 + 16} 650 H${e} V506 M${e} 474 V${y0} H${b + 25} M${r1} 219 V${y0}`, R, 1.4, "none", D);
  // The lockout relay 86 also trips the LV incomer ACB (user's decision)
  g += path(`M${e + 16} 490 H${e + 36} V750 H${b + 25}`, R, 1.4, "none", D) + arrowLeft(b + 20, 750);
  g += arrowLeft(b + 20, y0) + arrowLeft(r1 + 30, y0) + arrowUp(e, 540) + line(r1, 490, r1, 650, B);
  g += relay(r1, 235, "50/51") + relay(r1, 267, "50G") + relay(r1, 490, "50/51") + relay(r2, 490, "51N") + relay(e, 490, "86") + relay(r1, 570, "87") + relay(r1, 650, "50/51") + relay(r2, 650, "51N");
  return g;
}

const moreOf = (m: SldModel, f: SldFeeder) => notesFor(m.equipNotes, f.tag, f.description).flatMap((t) => textLines(t, 20, 3));
function feeder(m: SldModel, f: SldFeeder, x: number, on: boolean): string {
  const block = f.type === "BLOCK";
  const motor = !block && f.type !== "FEEDER";
  const review = f.breaker.kind === "REVIEW";
  const acb = f.breaker.kind === "EDO ACB";
  const dash = f.standby ? "6 4" : "";
  const end = block ? 1035 : 1090;
  let g = line(x, LV, x, end, G, 1.6, dash);
  if (acb) g += drawOut(x, LV + 21, true) + drawOut(x, LV + 97, false);
  g += breaker(x, LV + 59);
  g += text(x + 16, LV + 56, review || !f.breaker.ratingA ? "REVIEW" : `${f.breaker.ratingA} A`, { s: 12, b: true, c: review ? R : K });
  // The breaker type of the PMCC/IMCC block feeders is not defined in the app.
  if (review) g += text(x + 16, LV + 70, `${fmt(f.designA)} A req.`, { s: 10.5 });
  else g += text(x + 16, LV + 70, block ? TBP : `${f.protection.device.replace("EDO ", "")} ${f.protection.releaseCode} ${f.protection.poles}P`, { s: 10.5 });
  {
    g += line(x, 985, x + 32, 985, B, 1.3) + ct(x, 985) + text(x + 12, 971, f.protection.ctRatio ?? `CT ${TBP}`, { s: 10.5 }) + relay(x + 44, 992, "MPR", 14);
    const label = block ? "" : f.type === "VFD" ? "VFD" : f.starter === "Star-delta" ? "Y-D" : f.starter === "Soft starter" ? "SS" : motor ? "DOL" : "";
    if (label) g += `<rect x="${x - 17}" y="1024" width="34" height="24" fill="#ffffff" stroke="${M}" stroke-width="1.6"/>` + text(x, 1040, label, { a: "middle", s: 11, b: true });
  }
  let y: number;
  if (motor) { g += circle(x, 1105, 16, M) + text(x, 1110, "M", { a: "middle", s: 14, b: true }); y = 1140; }
  else { g += path(`M${x - 7} ${end} h14 l-7 13 Z`, G, 1.6, "#ffffff"); y = end + 32; }
  const put = (s: string, o: { b?: boolean; c?: string; s?: number } = {}) => { g += text(x, y, s, { a: "middle", s: 11, ...o }); y += 13; };
  if (f.tag) put(f.tag.length > 16 ? `${f.tag.slice(0, 15)}.` : f.tag, { b: true, c: M });
  for (const l of wrap(f.description)) put(l, { b: true, s: 11.5 });
  if (block) { for (const l of (f.note ?? "").split(", ")) put(l); put(`${f.listed ?? 1} CT + MPR`); return g; }
  if (f.ratedKw) put(`${fmt(f.ratedKw)} kW`);
  put(`${fmt(f.currentA)} A`);
  put(`Cable ${TBP}`);
  if (f.standby) {
    put(on ? `STANDBY ${fmt(f.standbyKva)} kVA` : "STANDBY", { b: true, c: R, s: 10.5 });
    if (f.replaces) { put("replaces", { s: 10 }); put(f.replaces.length > 18 ? `${f.replaces.slice(0, 17)}.` : f.replaces, { s: 10 }); }
  } else if (on && f.replacedBy) put("OFF: standby ON", { b: true, c: R, s: 10.5 });
  moreOf(m, f).forEach((t) => { g += text(x, y, t, { a: "middle", s: 10 }); y += 12; });
  return g;
}

/** One set (or one transformer of it, `section`) from the HV bus to the loads. */
export function renderSetAnsiSvg(model: SldModel, set: SldSet, opts: DrawOptions = {}): SldSvg {
  const h = opts.hv ?? EMPTY_HV_DATA;
  const v = (s: string) => s.trim() || TBP;
  const on = !!opts.standbyOn;
  const one = opts.section !== undefined && !!set.sections[opts.section];
  const first = one ? opts.section! : 0;
  const last = one ? first : set.sections.length - 1;
  const stubL = one && first > 0;
  const stubR = one && first < set.sections.length - 1;
  let x = 50 + (stubL ? 70 : 0);
  const secs = set.sections.slice(first, last + 1).map((s) => { const w = Math.max(s.feeders.length * COL, MIN_W); const r = { s, x, w }; x += w + GAP; return r; });
  const end = secs[secs.length - 1].x + secs[secs.length - 1].w;
  const width = end + (stubR ? 180 : 50);
  const extra = 12 * Math.max(0, ...set.sections.slice(first, last + 1).flatMap((x) => x.feeders.map((f) => moreOf(model, f).length)));
  const height = 1370 + extra;
  let g = text(secs[0].x, HV - 34, "HV BUS", { c: M, b: true, s: 15 }) + text(secs[0].x, HV - 14, `${v(h.hvBusA)} A, 6.6 kV, 3P, ${v(h.hvBusKa)} kA`, { s: 14 }) + line(secs[0].x, HV, end, HV, G, 4);

  const coupler = (i: number, c: number, to?: string) => {
    const s2 = `${model.basis.ct.meteringSecondaryA}/${model.basis.ct.protectionSecondaryA}`;
    const lines = [`${model.couplerAcbA ? `${fmt(model.couplerAcbA)} A EDO` : TBP}`, "ACB, N.O.", `CT ${model.couplerCtA ? `${model.couplerCtA}/${s2}` : TBP}`, ...(to ? [`to bus ${to}`] : [])];
    return line(c - GAP / 2, LV, c + GAP / 2, LV, G, 1.8) + `<g transform="rotate(-90 ${c} ${LV})">${drawOut(c, LV - 34, true)}${breaker(c, LV)}${drawOut(c, LV + 34, false)}</g>`
      + text(c, LV + 34, set.couplers[i] ?? `BC${i + 1}`, { a: "middle", b: true, s: 12 }) + lines.map((t, k) => text(c, LV + 49 + k * 14, t, { a: "middle", s: 11 })).join("");
  };

  secs.forEach(({ s, x: sx, w }, k) => {
    const r = sx + w;
    g += branch(model, s.name, sx + 190, h);
    if (on && (s.standbyKva > 0 || s.offKva > 0)) {
      g += text(r, LV - 69, `with standby ${fmt(s.kvaWithStandby)} kVA, ${s.loadingPctWithStandby.toFixed(1)} %: ${s.withinLimitWithStandby ? "within the limit" : "OVER the limit"}`, { a: "end", b: true, s: 12, c: s.withinLimitWithStandby ? OK : R });
    }
    g += text(r, LV - 50, `BUS ${s.name}`, { c: M, b: true, s: 15, a: "end" }) + text(r, LV - 31, `${v(h.lvBusA)} A, ${model.secondaryV} V, 3P, ${v(h.lvBusKa)} kA`, { a: "end" }) + text(r, LV - 13, `load ${fmt(s.kva)} kVA, ${s.loadingPct.toFixed(1)} %`, { a: "end" });
    g += line(sx, LV, r, LV, G, 4);
    s.feeders.forEach((f, i) => { const fx = sx + COL / 2 + i * COL - 14; g += feederStart(f, fx - COL / 2 + 6, LV + 4, COL - 4, 390 + extra) + feeder(model, f, fx, on) + "</g>"; });
    if (k < secs.length - 1) g += coupler(first + k, r + GAP / 2);
  });
  if (stubL) g += line(20, LV, secs[0].x, LV, G, 1.8) + text(20, LV + 20, set.couplers[first - 1] ?? "", { b: true, s: 12 }) + text(20, LV + 34, `to ${set.sections[first - 1].name}`, { s: 11 });
  if (stubR) g += coupler(first, end + GAP / 2, set.sections[first + 1].name);

  const legend = [
    `${TBP} = to be provided. Square = breaker (double arrows: draw-out); MPR = motor protection relay on PROFINET (ACBs and MFMs: separate switches; one MFM per incomer and outgoing, not drawn); TM = thermal-magnetic, LSIG = electronic release; DOL, Y-D, SS = starter; dashed feeder = standby, not counted.`,
    "50/51 phase overcurrent; 50G earth fault; 51N neutral overcurrent; 87 differential; 86 lockout, trips the HV breaker and the LV incomer ACB. Dashed red = trip.",
    "Relay functions and winding connection: as agreed for the preliminary design. Relay settings are not covered.",
  ];
  // One transformer is narrow: the long lines are broken there.
  const chars = Math.floor((width - 70) / 6.1);
  legend.flatMap((t) => wrapLong(t, chars)).forEach((t, i) => { g += text(secs[0].x, height - 82 + i * 15, t, { s: 12, c: "#4a4a4a" }); });
  const label = `Single-line diagram of set ${set.index}${one ? `, transformer ${secs[0].s.name}` : ""}: HV bus, transformer protection, incomer ACB, LV bus and feeders.`;
  const n = model.equipNotes, w = model.voltageV;
  return sheet(width, height, label, g, n && [n.panel, ...secs.map((x) => n[`@in|${w}|${x.s.name}`]), ...set.couplers.slice(first, one ? first + 1 : undefined).map((c) => n[`@bc|${w}|${c}`])].flatMap((x) => x ?? []));
}

function wrapLong(s: string, n: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(" ")) { if (cur && cur.length + w.length + 1 > n) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  return [...out, cur];
}
