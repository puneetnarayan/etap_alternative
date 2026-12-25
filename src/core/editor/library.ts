/**
 * Equipment library of the SLD editor: one definition per type, holding its symbol, its terminals and its basic fields.
 * Symbols are drawn vertically around (0, 0); terminals sit on the 10-unit grid. 1 unit = 0.25 mm on paper.
 * The symbols follow IEC 60617 / ANSI drawing practice but have NOT been checked against the standards (OPEN_ITEMS.md).
 * No rating is filled in by the library: every value is typed by the user.
 */

export type SymbolStyle = "iec" | "ansi";
export type TermKind = "power" | "control";
export interface Term {
  id: string; x: number; y: number;
  /** Direction in which a wire leaves the terminal. */
  dx: number; dy: number;
  kind: TermKind;
  /** Property holding the voltage (kV) at this terminal when it is not the voltage of the equipment (a transformer secondary). */
  voltageKey?: string;
}
export interface FieldDef { key: string; label: string; unit?: string; kind: "number" | "text" }
export interface TypeDef {
  type: string; name: string; category: string;
  /** Short text shown with the rating, e.g. "VCB". */
  short: string;
  /** Start of the automatic tag. */
  prefix: string;
  /** Half width and half height of the symbol. */
  hw: number; hh: number;
  terms: Term[]; fields: FieldDef[]; draw: (p: Pen) => string;
  keywords?: string;
}
export interface Pen { ink: string; paper: string; rot: number; style: SymbolStyle }

export const FONT = "Helvetica, Arial, sans-serif";
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ln = (p: Pen, x1: number, y1: number, x2: number, y2: number, dash = "") =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${p.ink}" stroke-width="1.6"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
const pa = (p: Pen, d: string, fill = "none") => `<path d="${d}" fill="${fill}" stroke="${p.ink}" stroke-width="1.6"/>`;
const ci = (p: Pen, x: number, y: number, r: number, fill = p.paper) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${p.ink}" stroke-width="1.6"/>`;
const re = (p: Pen, x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${p.paper}" stroke="${p.ink}" stroke-width="1.6"/>`;
/** Text centred on (x, y) that stays upright when the symbol is turned. */
const tx = (p: Pen, x: number, y: number, s: string, size = 11) =>
  `<text x="${x}" y="${+(y + size * 0.35).toFixed(2)}" text-anchor="middle" font-family="${FONT}" font-size="${size}" font-weight="bold" fill="${p.ink}"${p.rot ? ` transform="rotate(${-p.rot} ${x} ${y})"` : ""}>${esc(s)}</text>`;

const stubs = (p: Pen, a: number, h = 20) => ln(p, 0, -h, 0, -a) + ln(p, 0, a, 0, h);
const earth = (p: Pen, y: number) => ln(p, -9, y, 9, y) + ln(p, -6, y + 4, 6, y + 4) + ln(p, -3, y + 8, 3, y + 8);
const contact = (p: Pen) => stubs(p, 8) + ln(p, 0, 8, -10, -7); // the blade, drawn open
const cross = (p: Pen) => ln(p, -4, -12, 4, -4) + ln(p, -4, -4, 4, -12);
const breaker = (p: Pen) => (p.style === "ansi" ? stubs(p, 10) + re(p, -10, -10, 20, 20) : contact(p) + cross(p));
/** ANSI low-voltage moulded-case breaker: an arc bridging the gap. */
const mccb = (p: Pen) => (p.style === "ansi" ? stubs(p, 9) + pa(p, "M0 -9 A 10 10 0 0 1 0 9") : contact(p) + cross(p));
const disconnector = (p: Pen) => contact(p) + ln(p, -6, -8, 6, -8);
const box = (p: Pen, s: string, size = 11, hw = 20) => stubs(p, 15) + re(p, -hw, -15, 2 * hw, 30) + tx(p, 0, 0, s, size);
const converter = (p: Pen, a: string, b: string) => stubs(p, 15) + re(p, -20, -15, 40, 30) + ln(p, -20, 15, 20, -15) + tx(p, -10, -6, a, 12) + tx(p, 10, 7, b, 12);
const starter = (p: Pen, inner: string) => stubs(p, 15) + re(p, -20, -15, 40, 30) + inner;
const rotating = (p: Pen, a: string, b: string) => ln(p, 0, -30, 0, -17) + ci(p, 0, 2, 19) + tx(p, 0, -3, a, 13) + tx(p, 0, 10, b, 9);
const coil = (y: number, up: boolean) => `M-16 ${y} ${Array.from({ length: 4 }, () => `l4 ${up ? -9 : 9} l4 ${up ? 9 : -9}`).join(" ")}`;
const transformer = (p: Pen) => (p.style === "ansi"
  ? stubs(p, 14, 30) + pa(p, coil(-5, true)) + pa(p, coil(5, false))
  : stubs(p, 21, 30) + ci(p, 0, -8, 13) + ci(p, 0, 8, 13, "none"));
const cable = (p: Pen, dash = "") => ln(p, 0, -20, 0, 20, dash) + pa(p, "M-6 -14 H6 L0 -5 Z", p.paper) + pa(p, "M-6 14 H6 L0 5 Z", p.paper);
const meter = (p: Pen, s: string) => ln(p, -20, 0, -12, 0) + ci(p, 0, 0, 12) + tx(p, 0, 0, s, 11);
const meterBox = (p: Pen, s: string, size: number) => ln(p, -20, 0, -15, 0) + re(p, -15, -11, 30, 22) + tx(p, 0, 0, s, size);

const t = (id: string, x: number, y: number, dx: number, dy: number, kind: TermKind = "power", voltageKey?: string): Term => ({ id, x, y, dx, dy, kind, ...(voltageKey ? { voltageKey } : {}) });
const IN = (h = 20) => t("in", 0, -h, 0, -1);
const OUT = (h = 20, v?: string) => t("out", 0, h, 0, 1, "power", v);
const LEFT = t("in", -20, 0, -1, 0, "control");
const num = (key: string, label: string, unit?: string): FieldDef => ({ key, label, unit, kind: "number" });
const txt = (key: string, label: string): FieldDef => ({ key, label, kind: "text" });

const A = num("ratedA", "Rated current", "A");
const KA = num("breakingKa", "Breaking capacity (manufacturer data)", "kA");
const POLES = num("poles", "Poles");
const KVA = num("kva", "Rating", "kVA");
const KW = num("kw", "Rating", "kW");
const LV = num("lvKv", "Secondary voltage", "kV");
const OUTKV = num("outKv", "Output voltage", "kV");
const VG = txt("vectorGroup", "Vector group");
const Z = num("impedancePct", "Impedance (nameplate)", "%");

const two = (type: string, name: string, category: string, short: string, prefix: string, draw: TypeDef["draw"], fields: FieldDef[], o: Partial<TypeDef> = {}): TypeDef =>
  ({ type, name, category, short, prefix, draw, fields, hw: 12, hh: 20, terms: [IN(), OUT()], ...o });

const SW = "Switchgear", INS = "Instrumentation", DIS = "Distribution", TR = "Transformers", MD = "Motors and drives", OT = "Sources and other";

export const LIBRARY: TypeDef[] = [
  two("cb", "Circuit breaker", SW, "CB", "CB", breaker, [A, KA, POLES]),
  two("vcb", "Vacuum circuit breaker (VCB)", SW, "VCB", "VCB", breaker, [A, KA, POLES], { keywords: "33 kV 6.6 kV" }),
  two("sf6", "SF6 circuit breaker", SW, "SF6", "SF6", breaker, [A, KA, POLES]),
  two("acb", "Air circuit breaker (ACB)", SW, "ACB", "ACB", breaker, [A, KA, POLES], { keywords: "415 V incomer coupler" }),
  two("mccb", "Moulded-case circuit breaker (MCCB)", SW, "MCCB", "MCCB", mccb, [A, KA, POLES]),
  two("mcb", "Miniature circuit breaker (MCB)", SW, "MCB", "MCB", mccb, [A, KA, POLES]),
  two("mpcb", "Motor protection circuit breaker (MPCB)", SW, "MPCB", "MPCB", mccb, [A, KA]),
  two("isolator", "Isolator (switch-disconnector)", SW, "ISO", "ISO", (p) => disconnector(p) + ci(p, 0, -5, 2.6), [A], { keywords: "load break switch" }),
  two("disconnector", "Disconnector (off-load)", SW, "DS", "DS", disconnector, [A], { keywords: "isolator" }),
  two("earthswitch", "Earthing switch", SW, "ES", "ES", (p) => ln(p, 0, -20, 0, -8) + ln(p, 0, 6, -10, -7) + ln(p, -6, -8, 6, -8) + ln(p, 0, 6, 0, 11) + earth(p, 11), [num("ratedKa", "Short-time rating (manufacturer data)", "kA")], { terms: [IN()], keywords: "grounding" }),
  two("contactor", "Contactor", SW, "CTR", "K", (p) => contact(p) + pa(p, "M-4 -8 A 4 4 0 0 0 4 -8"), [A]),
  two("fuse", "Fuse", SW, "FUSE", "F", (p) => re(p, -6, -12, 12, 24) + ln(p, 0, -20, 0, 20), [A]),

  two("ct", "Current transformer (CT)", INS, "CT", "CT", (p) => (p.style === "ansi"
    ? ln(p, 0, -20, 0, 20) + pa(p, "M8 -12 A 6 6 0 0 0 8 0 A 6 6 0 0 0 8 12") + ln(p, 8, 0, 20, 0)
    : ln(p, 0, -20, 0, 20) + ci(p, 0, 0, 8, "none") + ln(p, 8, 0, 20, 0) + ln(p, 11, 4, 14, -4) + ln(p, 15, 4, 18, -4)),
  [num("primaryA", "Primary", "A"), num("secondaryA", "Secondary", "A"), txt("accuracy", "Accuracy class")], { hw: 20, terms: [IN(), OUT(), t("sec", 20, 0, 1, 0, "control")] }),
  two("vt", "Voltage transformer (PT / VT)", INS, "VT", "VT", (p) => ln(p, 0, -20, 0, -14) + ci(p, 0, -6, 8) + ci(p, 0, 5, 8, "none") + ln(p, 8, 5, 20, 5) + ln(p, 20, 5, 20, 0),
    [num("secondaryV", "Secondary", "V"), txt("accuracy", "Accuracy class")], { hw: 20, terms: [IN(), t("sec", 20, 0, 1, 0, "control")], keywords: "potential transformer" }),
  two("ammeter", "Ammeter", INS, "A", "AM", (p) => meter(p, "A"), [txt("range", "Range")], { hw: 20, hh: 12, terms: [LEFT] }),
  two("voltmeter", "Voltmeter", INS, "V", "VM", (p) => meter(p, "V"), [txt("range", "Range")], { hw: 20, hh: 12, terms: [LEFT] }),
  two("mfm", "Multifunction meter", INS, "MFM", "MFM", (p) => meterBox(p, "MFM", 10), [txt("accuracy", "Accuracy class")], { hw: 20, hh: 12, terms: [LEFT] }),
  two("energymeter", "Energy meter", INS, "Wh", "EM", (p) => meterBox(p, "Wh", 10) + ln(p, -15, -7, 15, -7), [txt("accuracy", "Accuracy class")], { hw: 20, hh: 12, terms: [LEFT], keywords: "kwh" }),
  two("relay", "Protection relay", INS, "RELAY", "RLY", (p) => (p.style === "ansi" ? meter(p, "R") : meterBox(p, "I>", 11)), [txt("functions", "Functions (e.g. 50/51)")], { hw: 20, hh: 12, terms: [LEFT, t("out", 20, 0, 1, 0, "control")] }),

  two("busbar", "Busbar", DIS, "BUS", "BUS", (p) => `<rect x="-20" y="-3" width="40" height="6" fill="${p.ink}"/>`, [A, num("ratedKa", "Short-time rating (manufacturer data)", "kA"), txt("material", "Material")], { hw: 20, hh: 5, terms: [], keywords: "bus section" }),
  two("busduct", "Bus duct", DIS, "BD", "BD", (p) => ln(p, -4, -14, -4, 14) + ln(p, 4, -14, 4, 14) + ln(p, -7, -14, 7, -14) + ln(p, -7, 14, 7, 14) + stubs(p, 14), [A, num("lengthM", "Length", "m")]),
  two("cable", "Power cable", DIS, "CBL", "CBL", (p) => cable(p), [txt("size", "Cores and size"), num("lengthM", "Length", "m"), num("runs", "Parallel runs")]),
  two("controlcable", "Control cable", DIS, "CC", "CC", (p) => cable(p, "4 3"), [txt("size", "Cores and size"), num("lengthM", "Length", "m")], { terms: [t("in", 0, -20, 0, -1, "control"), t("out", 0, 20, 0, 1, "control")] }),
  two("db", "Distribution board", DIS, "DB", "DB", (p) => box(p, "DB"), [A], { hw: 20 }),
  two("mcc", "Motor control centre (MCC)", DIS, "MCC", "MCC", (p) => box(p, "MCC"), [A], { hw: 20 }),
  two("pcc", "Power control centre (PCC)", DIS, "PCC", "PCC", (p) => box(p, "PCC"), [A], { hw: 20 }),
  two("capacitor", "Capacitor bank", DIS, "CAP", "CAP", (p) => ln(p, 0, -20, 0, -5) + ln(p, -10, -5, 10, -5) + ln(p, -10, 1, 10, 1) + ln(p, 0, 1, 0, 11) + earth(p, 11), [num("kvar", "Rating", "kVAr")], { terms: [IN()] }),
  two("filter", "Harmonic filter", DIS, "HF", "HF", (p) => ln(p, 0, -20, 0, -16) + pa(p, "M0 -16 a4 4 0 0 1 0 8 a4 4 0 0 1 0 8") + ln(p, -9, 3, 9, 3) + ln(p, -9, 8, 9, 8) + ln(p, 0, 0, 0, 3) + ln(p, 0, 8, 0, 12) + earth(p, 12), [num("kvar", "Rating", "kVAr"), txt("tuning", "Tuning")], { terms: [IN()] }),
  two("reactor", "Reactor", DIS, "REA", "REA", (p) => stubs(p, 12) + pa(p, "M0 -12 a4 4 0 0 1 0 8 a4 4 0 0 1 0 8 a4 4 0 0 1 0 8"), [A, num("impedancePct", "Impedance (nameplate)", "%")]),

  two("tx2", "Two-winding transformer", TR, "TR", "TR", (p) => transformer(p), [KVA, LV, VG, Z], { hw: 18, hh: 30, terms: [IN(30), OUT(30, "lvKv")] }),
  two("tx3", "Three-winding transformer", TR, "TR", "TR", (p) => ln(p, 0, -30, 0, -20) + ci(p, 0, -8, 12) + ci(p, -9, 7, 12, "none") + ci(p, 9, 7, 12, "none") + pa(p, "M-9 19 V25 H-20 V30 M9 19 V25 H20 V30"), [KVA, LV, num("tvKv", "Tertiary voltage", "kV"), VG, Z],
    { hw: 22, hh: 30, terms: [IN(30), t("lv", -20, 30, 0, 1, "power", "lvKv"), t("tv", 20, 30, 0, 1, "power", "tvKv")] }),
  two("txaux", "Auxiliary transformer", TR, "AUX TR", "AT", (p) => transformer(p), [KVA, LV, VG, Z], { hw: 18, hh: 30, terms: [IN(30), OUT(30, "lvKv")] }),
  two("txdist", "Distribution transformer", TR, "DIST TR", "DT", (p) => transformer(p), [KVA, LV, VG, Z], { hw: 18, hh: 30, terms: [IN(30), OUT(30, "lvKv")] }),
  two("txrect", "Rectifier transformer", TR, "RECT TR", "RT", (p) => transformer(p), [KVA, LV, VG, Z], { hw: 18, hh: 30, terms: [IN(30), OUT(30, "lvKv")] }),

  two("motor", "Induction motor", MD, "M", "M", (p) => rotating(p, "M", "3~"), [KW, num("fla", "Full-load current", "A"), num("pf", "Power factor"), num("efficiencyPct", "Efficiency", "%"), num("rpm", "Speed", "rpm")], { hw: 20, hh: 30, terms: [IN(30)] }),
  two("syncmotor", "Synchronous motor", MD, "SM", "SM", (p) => rotating(p, "MS", "3~"), [KW, num("fla", "Full-load current", "A"), num("pf", "Power factor"), num("rpm", "Speed", "rpm")], { hw: 20, hh: 30, terms: [IN(30)] }),
  two("vfd", "Variable frequency drive (VFD)", MD, "VFD", "VFD", (p) => converter(p, "f1", "f2"), [KW, A], { hw: 20, keywords: "drive inverter" }),
  two("softstarter", "Soft starter", MD, "SS", "SS", (p) => starter(p, pa(p, "M-14 9 H-4 L6 -5 H14") + tx(p, -10, -6, "SS", 9)), [KW, A], { hw: 20 }),
  two("dol", "DOL starter", MD, "DOL", "DOL", (p) => box(p, "DOL"), [KW, A], { hw: 20 }),
  two("stardelta", "Star-delta starter", MD, "Y/D", "SD", (p) => starter(p, pa(p, "M-10 7 V-1 M-10 -1 L-16 -8 M-10 -1 L-4 -8") + pa(p, "M4 7 H16 L10 -7 Z")), [KW, A], { hw: 20 }),
  two("reversing", "Reversing starter", MD, "RDOL", "RDOL", (p) => starter(p, pa(p, "M-13 -5 H13 M8 -9 L13 -5 L8 -1 M13 6 H-13 M-8 2 L-13 6 L-8 10")), [KW, A], { hw: 20, keywords: "rdol" }),

  two("grid", "Utility supply", OT, "GRID", "GRID", (p) => re(p, -15, -20, 30, 28) + pa(p, "M-15 -20 L15 8 M15 -20 L-15 8 M0 -20 L15 -6 M-15 -6 L0 8 M0 -20 L-15 -6 M15 -6 L0 8") + ln(p, 0, 8, 0, 20), [num("faultMva", "Fault level (from the utility)", "MVA")], { hw: 15, terms: [OUT()], keywords: "source incoming" }),
  two("generator", "Generator", OT, "G", "G", (p) => ln(p, 0, 30, 0, 17) + ci(p, 0, -2, 19) + tx(p, 0, -7, "G", 13) + tx(p, 0, 6, "3~", 9), [KVA, num("pf", "Power factor")], { hw: 20, hh: 30, terms: [OUT(30)], keywords: "source" }),
  two("dgset", "DG set", OT, "DG", "DG", (p) => ln(p, 0, 30, 0, 17) + re(p, -22, -23, 44, 40) + ci(p, 0, -3, 17) + tx(p, 0, -3, "DG", 12), [KVA, num("pf", "Power factor")], { hw: 22, hh: 30, terms: [OUT(30)], keywords: "diesel source" }),
  two("ups", "UPS", OT, "UPS", "UPS", (p) => box(p, "UPS"), [KVA, OUTKV, num("backupMin", "Backup time", "min")], { hw: 20, terms: [IN(), OUT(20, "outKv")] }),
  two("battery", "Battery bank", OT, "BATT", "BAT", (p) => ln(p, 0, -20, 0, -9) + ln(p, -10, -9, 10, -9) + ln(p, -5, -4, 5, -4) + ln(p, -10, 1, 10, 1) + ln(p, -5, 6, 5, 6) + ln(p, 0, 6, 0, 14), [num("ah", "Capacity", "Ah")], { terms: [IN()] }),
  two("charger", "Battery charger", OT, "CHGR", "BC", (p) => converter(p, "~", "="), [A, OUTKV], { hw: 20, terms: [IN(), OUT(20, "outKv")] }),
  two("rectifier", "Rectifier", OT, "RECT", "REC", (p) => stubs(p, 15) + re(p, -20, -15, 40, 30) + pa(p, "M-8 -6 H8 L0 6 Z M-8 6 H8 M0 -15 V-6 M0 6 V15"), [KW, OUTKV], { hw: 20, terms: [IN(), OUT(20, "outKv")] }),
  two("inverter", "Inverter", OT, "INV", "INV", (p) => converter(p, "=", "~"), [KVA, OUTKV], { hw: 20, terms: [IN(), OUT(20, "outKv")] }),
  two("sts", "Static transfer switch", OT, "STS", "STS", (p) => re(p, -20, -10, 40, 25) + ln(p, -10, -20, -10, -10) + ln(p, 10, -20, 10, -10) + ln(p, 0, 15, 0, 20) + tx(p, 0, 3, "STS", 11), [A], { hw: 20, terms: [t("in", -10, -20, 0, -1), t("in2", 10, -20, 0, -1), OUT()] }),
  two("load", "Outgoing feeder / load", OT, "LOAD", "FDR", (p) => ln(p, 0, -20, 0, 6) + pa(p, "M-7 6 H7 L0 19 Z", p.ink), [KW, A], { terms: [IN()], keywords: "spare" }),
  two("earth", "Earth", OT, "E", "E", (p) => ln(p, 0, -20, 0, 0) + earth(p, 0), [], { hh: 20, terms: [IN()], keywords: "ground" }),
];

export const CATEGORIES = [...new Set(LIBRARY.map((d) => d.category))];
const BY_TYPE = new Map(LIBRARY.map((d) => [d.type, d]));
export const typeDef = (type: string): TypeDef | undefined => BY_TYPE.get(type);
export const isBar = (type: string) => type === "busbar";

/** Library entries that match every word typed (name, short text, prefix, category and keywords). */
export function searchLibrary(q: string): TypeDef[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return LIBRARY.filter((d) => { const s = `${d.name} ${d.short} ${d.prefix} ${d.category} ${d.keywords ?? ""}`.toLowerCase(); return words.every((w) => s.includes(w)); });
}

/** Rating line of the label: only values the user has typed. */
export function ratingText(type: string, props: Record<string, string | number>): string {
  const d = typeDef(type);
  if (!d) return "";
  if (type === "ct") return props.primaryA ? `CT ${props.primaryA}/${props.secondaryA ?? "?"} A` : "CT";
  const f = d.fields.find((x) => x.unit && ["ratedA", "kva", "kw", "kvar", "ah", "size"].includes(x.key) && props[x.key] !== undefined) ?? d.fields.find((x) => (x.key === "size" || x.key === "functions") && props[x.key] !== undefined);
  return f ? `${d.short} ${props[f.key]}${f.unit ? ` ${f.unit}` : ""}` : d.short;
}
