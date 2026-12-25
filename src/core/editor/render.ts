import { boxOf, barBox, barHorizontal, pathD, wireOf, type Wire } from "./geometry";
import { esc, FONT, isBar, LIBRARY, ratingText, typeDef, type SymbolStyle } from "./library";
import { sheetUnits, type EditorProject, type Equipment, type Placement, type Sheet } from "./model";

/** The same code draws the screen, the SVG file and the PDF, so they cannot differ. All text typed by the user is escaped. */
export interface Colors { ink: string; paper: string; muted: string }
export const LIGHT: Colors = { ink: "#1d2227", paper: "#ffffff", muted: "#5d666e" };
export const DARK: Colors = { ink: "#e6e9ec", paper: "#1b2026", muted: "#9aa4ad" };

const text = (x: number, y: number, s: string, o: { a?: string; size?: number; bold?: boolean; fill: string }) =>
  `<text x="${x}" y="${y}" text-anchor="${o.a ?? "start"}" font-family="${FONT}" font-size="${o.size ?? 11}"${o.bold ? ' font-weight="bold"' : ""} fill="${o.fill}">${esc(s)}</text>`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);
export const kvText = (kv: number) => (kv < 1 ? `${+(kv * 1000).toFixed(1)} V` : `${kv} kV`);

/** Symbol and label of one item. */
export function itemSvg(e: Equipment, pl: Placement, style: SymbolStyle, c: Colors): string {
  const d = typeDef(e.type);
  if (!d) return "";
  if (isBar(e.type)) {
    const b = barBox(pl), h = barHorizontal(pl);
    const bar = `<line x1="${b.x1}" y1="${b.y1}" x2="${b.x2}" y2="${b.y2}" stroke="${c.ink}" stroke-width="5"/>`;
    const info = [e.name, e.voltageKv ? kvText(e.voltageKv) : "", e.props.ratedA !== undefined ? `${e.props.ratedA} A` : ""].filter(Boolean).join(", ");
    const x = h ? b.x1 : b.x1 + 10, y = h ? b.y1 - 9 : b.y1 + 10;
    return bar + `<text x="${x}" y="${y}" font-family="${FONT}" font-size="12" fill="${c.ink}"><tspan font-weight="bold">${esc(e.tag)}</tspan>${info ? `<tspan dx="8" fill="${c.muted}">${esc(info)}</tspan>` : ""}</text>`;
  }
  const body = `<g transform="translate(${pl.x} ${pl.y})${pl.rot ? ` rotate(${pl.rot})` : ""}">${d.draw({ ink: c.ink, paper: c.paper, rot: pl.rot, style })}</g>`;
  const b = boxOf(e.type, pl);
  const volts = d.terms.some((t) => t.voltageKey) && e.voltageKv ? `${kvText(e.voltageKv)}${d.terms.filter((t) => t.voltageKey).map((t) => { const v = Number(e.props[t.voltageKey!]); return v ? ` / ${kvText(v)}` : ""; }).join("")}` : "";
  const lines: [string, boolean][] = [[cut(e.tag, 22), true]];
  if (e.name) lines.push([cut(e.name, 22), false]);
  const r = ratingText(e.type, e.props);
  if (r) lines.push([cut(r, 24), false]);
  if (volts) lines.push([volts, false]);
  const horizontal = barHorizontal(pl);
  const left = pl.rot === 0 && d.terms.some((t) => t.kind === "control" && t.dx > 0) && !d.terms.some((t) => t.dx < 0); // the wire of a CT or VT leaves on the right
  const labels = horizontal
    ? lines.map(([s, bold], i) => text(left ? b.x1 - 5 : b.x2 + 5, pl.y + 4 + (i - (lines.length - 1) / 2) * 12, s, { a: left ? "end" : "start", bold, fill: bold ? c.ink : c.muted, size: bold ? 11 : 10 }))
    : lines.map(([s, bold], i) => text(pl.x, b.y1 - 6 - (lines.length - 1 - i) * 12, s, { a: "middle", bold, fill: bold ? c.ink : c.muted, size: bold ? 11 : 10 }));
  return body + labels.join("");
}

export function wireSvg(w: Wire, c: Colors): string {
  return `<path d="${pathD(w.pts)}" fill="none" stroke="${c.ink}" stroke-width="${w.kind === "control" ? 1.1 : 1.6}"${w.kind === "control" ? ' stroke-dasharray="5 3"' : ""}/>`
    + w.taps.map((q) => `<circle cx="${q.x}" cy="${q.y}" r="4" fill="${c.ink}"/>`).join("");
}

/** Page frame and a simple title block (to be replaced by the user's own title block). */
export function frameSvg(p: EditorProject, sheet: Sheet, c: Colors): string {
  const { w, h } = sheetUnits(sheet);
  const M = 32, W = 520, H = 84, x = w - M - W, y = h - M - H;
  const ln = (x1: number, y1: number, x2: number, y2: number) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.ink}" stroke-width="1"/>`;
  const n = p.sheets.findIndex((s) => s.id === sheet.id) + 1;
  const T = (tx: number, ty: number, label: string, value: string, bold = false) => text(tx, ty, label, { size: 9, fill: c.muted }) + text(tx, ty + 15, value, { size: 13, bold, fill: c.ink });
  return `<rect x="${M}" y="${M}" width="${w - 2 * M}" height="${h - 2 * M}" fill="none" stroke="${c.ink}" stroke-width="1.6"/>`
    + `<rect x="${x}" y="${y}" width="${W}" height="${H}" fill="${c.paper}" stroke="${c.ink}" stroke-width="1.2"/>`
    + ln(x, y + 32, x + W, y + 32) + ln(x, y + 62, x + W, y + 62) + ln(x + 360, y + 32, x + 360, y + 62)
    + T(x + 8, y + 12, "Project", cut(p.name, 60), true) + T(x + 8, y + 42, "Drawing", cut(`Single-line diagram - ${sheet.name}`, 46)) + T(x + 368, y + 42, "Sheet", `${n} of ${p.sheets.length}   ${p.modifiedAt.slice(0, 10)}`)
    + text(x + 8, y + 77, "PRELIMINARY - not for construction. Ratings are as entered by the user and are not verified.", { size: 10, fill: c.ink });
}

export function renderSheetSvg(p: EditorProject, sheetId: string, o: { style: SymbolStyle; colors?: Colors }): { svg: string; width: number; height: number; outside: number } {
  const sheet = p.sheets.find((s) => s.id === sheetId)!;
  const c = o.colors ?? LIGHT;
  const { w, h } = sheetUnits(sheet);
  const visible = new Set(p.layers.filter((l) => l.visible).map((l) => l.id));
  const eq = new Map(p.equipment.map((e) => [e.id, e]));
  const placed = p.placements.filter((x) => x.sheetId === sheetId && visible.has(x.layerId));
  const shown = new Set(placed.map((x) => x.equipmentId));
  const wires = p.connections.filter((k) => shown.has(k.a.equipmentId) && shown.has(k.b.equipmentId)).map((k) => wireOf(p, k)).filter((x) => x !== null);
  const outside = placed.filter((x) => { const b = boxOf(eq.get(x.equipmentId)!.type, x); return b.x1 < 32 || b.y1 < 32 || b.x2 > w - 32 || b.y2 > h - 32; }).length;
  const body = `<rect width="${w}" height="${h}" fill="${c.paper}"/>` + frameSvg(p, sheet, c) + wires.map((x) => wireSvg(x, c)).join("")
    + placed.map((x) => itemSvg(eq.get(x.equipmentId)!, x, o.style, c)).join("");
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`, width: w, height: h, outside };
}

/** All library symbols in both styles, for the user's check against the standards. A3. */
export function renderSymbolSheet(): { svg: string; width: number; height: number } {
  const c = LIGHT, W = 1680, H = 1188, cols = 9, cw = 180, ch = 180;
  const cells = LIBRARY.map((d, i) => {
    const x = 30 + (i % cols) * cw, y = 80 + Math.floor(i / cols) * ch;
    const one = (style: SymbolStyle, cx: number) => `<g transform="translate(${cx} ${y + 62}) scale(1.35)">${d.draw({ ink: c.ink, paper: c.paper, rot: 0, style })}</g>` + text(cx, y + 122, style.toUpperCase(), { a: "middle", size: 9, fill: c.muted });
    const words = d.name.split(" "), l1: string[] = [];
    while (words.length && [...l1, words[0]].join(" ").length <= 26) l1.push(words.shift()!);
    return `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="none" stroke="#c9ced3" stroke-width="1"/>` + one("iec", x + 48) + one("ansi", x + 132)
      + text(x + cw / 2, y + 145, l1.join(" "), { a: "middle", size: 12, bold: true, fill: c.ink }) + (words.length ? text(x + cw / 2, y + 160, words.join(" "), { a: "middle", size: 12, bold: true, fill: c.ink }) : "");
  }).join("");
  return { width: W, height: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>${text(30, 40, `Symbol library: ${LIBRARY.length} types`, { size: 22, bold: true, fill: c.ink })}${text(30, 62, "Left: IEC style. Right: ANSI style (the same where no separate symbol is drawn). To be checked against the standards by the user.", { size: 13, fill: c.muted })}${cells}</svg>` };
}
