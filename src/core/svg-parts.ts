/** Pieces shared by the single-line drawings (sld-svg.ts, imcc-sld-svg.ts). */
export const SLD_COLORS = {
  line: "#2b3238", muted: "#5d666e", text: "#1d2227", acb: "#80DEEA", coupler: "#FFF9C4", mccb: "#FFFFFF", dol: "#BACEF3", vfd: "#CBFBB1",
  feeder: "#D8D4CA", block: "#E8D5C0", review: "#FFC7CE", ok: "#1E7B34", over: "#B3261E", ink: "#1b1b1b",
} as const;

const C = SLD_COLORS;
const FONT = "Helvetica, Arial, sans-serif";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function wrap(s: string, n = 13, max = 4): string[] {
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
  return out.slice(0, max);
}

interface TextOpts { size?: number; bold?: boolean; anchor?: "start" | "middle" | "end"; fill?: string }
export const text = (x: number, y: number, t: string, o: TextOpts = {}) =>
  `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? "middle"}" font-family="${FONT}" font-size="${o.size ?? 11}"${o.bold ? ' font-weight="bold"' : ""} fill="${o.fill ?? C.text}">${esc(t)}</text>`;
export const line = (x1: number, y1: number, x2: number, y2: number, w = 1.6, dash = "") =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${C.line}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
export const rect = (x: number, y: number, w: number, h: number, fill: string, dash = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${C.line}" stroke-width="1.4"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
export const circle = (cx: number, cy: number, r: number, fill = "none", dash = "") =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${C.line}" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
/** An X drawn with two lines (a breaker symbol): no special character needed. */
const cross = (cx: number, cy: number, h = 6) => line(cx - h, cy - h, cx + h, cy + h, 1.4) + line(cx - h, cy + h, cx + h, cy - h, 1.4);

/**
 * IEC 60617 style switching symbols, drawn vertically and centred on (cx, cy), 22 high, terminals at cy-11 and cy+11:
 * the open contact (a blade from the lower terminal) is a switch; with a cross at the contact it is a circuit-breaker;
 * with a small arc on the blade it is a contactor. `horizontal` turns it for a conductor that runs left to right.
 */
export function switchSymbol(cx: number, cy: number, kind: "breaker" | "contactor", o: { horizontal?: boolean; dash?: string } = {}): string {
  const d = o.dash ?? "";
  let g = line(cx, cy - 11, cx, cy - 5, 1.6, d) + line(cx, cy + 5, cx, cy + 11, 1.6, d);
  g += line(cx, cy + 5, cx - 7, cy - 6, 1.6, d); // the blade, drawn open
  g += line(cx - 3, cy - 5, cx + 3, cy - 5, 1.4, d); // the fixed contact
  if (kind === "breaker") g += cross(cx, cy - 5, 3.6);
  else g += `<path d="M ${cx - 6} ${cy - 1} A 3.5 3.5 0 0 0 ${cx - 6} ${cy + 5.5}" fill="none" stroke="${C.line}" stroke-width="1.3"${d ? ` stroke-dasharray="${d}"` : ""}/>`;
  return o.horizontal ? `<g transform="rotate(-90 ${cx} ${cy})">${g}</g>` : g;
}

/** Relay: IEC rectangle with the measuring symbol I> (overcurrent) and the tag MPR. */
export const relaySymbol = (x: number, y: number, dash = "") =>
  rect(x, y, 40, 14, "#FFFFFF", dash) + text(x + 9, y + 10.5, "I>", { size: 8.5, bold: true, fill: C.ink }) + text(x + 27, y + 10.5, "MPR", { size: 8.5, bold: true, fill: C.ink });

/** The finished drawing. `head`: lines above it (equipment data chosen by the user); without them the drawing starts at the top. */
export function sheet(width: number, height: number, label: string, g: string, head: readonly string[] = []): { svg: string; width: number; height: number } {
  const lines = head.flatMap((t) => wrap(t, Math.floor((width - 60) / 5.8), 50)), top = lines.length ? lines.length * 14 + 14 : 0, h = height + top;
  const body = top ? lines.map((t, i) => text(30, 20 + i * 14, t, { size: 11, anchor: "start" })).join("") + `<g transform="translate(0 ${top})">${g}</g>` : g;
  return { width, height: h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${h}" width="${width}" height="${h}" role="img" aria-label="${esc(label)}"><rect x="0" y="0" width="${width}" height="${h}" fill="#ffffff"/>${body}</svg>` };
}
