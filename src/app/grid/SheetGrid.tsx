"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as DE, type KeyboardEvent as KE, type PointerEvent as PE, type ReactNode } from "react";
import "./grid.css";

/**
 * The one editable table of the app: works like a spreadsheet. A page gives the columns, the rows and what to do with changed cells; the grid
 * knows nothing about loads. Used for the PMCC and IMCC load lists; use it for every new list that the user fills in (docs/load-list-sheet.md).
 */
export interface GridChoice { value: string; label: string }
export interface GridColumn {
  id: string;
  title: string;
  /** Heading over neighbouring columns with the same group, and the colour of the cells. */
  group: "in" | "own" | "out";
  kind: "text" | "number" | "list";
  width: number;
  choices?: GridChoice[];
  /** The choices are suggestions only. */
  free?: boolean;
  /** Dragging the fill handle counts a number at the end up: P-01, P-02 ... */
  series?: boolean;
  /** This cell has no meaning for the row (hatched, not editable). */
  off?: (cells: Record<string, string>) => boolean;
  /** Entries for the column menu, for example rename and delete. */
  menu?: { label: string; run: () => void }[];
  /** Read-only values from the layout app: blue. */
  layout?: boolean;
}
/** `cells` holds the stored values; read-only columns hold the text to show. */
export interface GridLine { row: number; cells: Record<string, string>; flags?: Record<string, string>; muted?: boolean; /** Cells changed by an update from a file, with the text before. */ was?: Record<string, string>; /** Row added by the update. */ fresh?: boolean; /** Cells whose value came from the library. */ took?: ReadonlySet<string>; /** Shown in blank cells, for example "to fill". */ hints?: Record<string, string> }
export interface GridEdit { row: number; id: string; value: string }

export interface SheetGridProps {
  label: string;
  columns: GridColumn[];
  lines: GridLine[];
  /** Number for the empty line at the end, where typing adds a row. */
  nextRow: number;
  /** The rows are given: no empty line for a new one. */
  fixed?: boolean;
  /** The first columns that stay in view when the table is moved sideways (as many as fit in less than half of it). */
  pin?: number;
  /** `typed` is true for one cell filled by hand, false for paste, fill and clear. */
  onEdit: (edits: GridEdit[], typed: boolean) => void;
  groupTitles: Record<GridColumn["group"], string>;
  onSelect?: (rows: number[]) => void;
  /** Selects and shows a row; a new object repeats the request. */
  goTo?: { row: number; id?: string } | null;
  find?: string;
  onlyFlagged?: boolean;
  /** Show these rows only. */
  only?: ReadonlySet<number> | null;
  /** An Excel file dropped on the table. */
  onFile?: (file: File) => void;
  onUndo: () => void;
  onRedo: () => void;
  height: CSSProperties["height"];
}

const H = 21;
const NUM_W = 46;
interface Pos { r: number; c: number }

export const choiceLabel = (col: GridColumn, v: string) => col.choices?.find((x) => x.value.toLowerCase() === v.toLowerCase())?.label ?? v;

export default function SheetGrid(p: SheetGridProps) {
  const { columns } = p;
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [cur, setCur] = useState<Pos>({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 0 });
  const [edit, setEditState] = useState<{ text: string; menu: boolean; hi: number; all: boolean } | null>(null);
  const editRef = useRef(edit); // leaving the field and a key press can both end the entry: only the first one counts
  const setEdit = (e: typeof edit) => { editRef.current = e; setEditState(e); };
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ id: string; down: boolean } | null>(null);
  const [head, setHead] = useState<{ id: string; x: number; y: number } | null>(null);
  const [fill, setFill] = useState<number | null>(null);
  const [view, setView] = useState({ top: 0, h: 600, w: 0 });
  const drag = useRef<"cells" | "rows" | "fill" | null>(null);

  // Which rows are shown, in which order. It is worked out when a filter, the search or the number of rows changes, not after every value:
  // a row must not jump away while it is being filled in.
  const find = (p.find ?? "").trim().toLowerCase();
  const order = useMemo(() => {
    const col = (id: string) => columns.find((c) => c.id === id);
    let ls = p.lines.filter((l) => Object.entries(filters).every(([id, v]) => (l.cells[id] ?? "") === v));
    if (p.onlyFlagged) ls = ls.filter((l) => l.flags && Object.keys(l.flags).length > 0);
    if (p.only) ls = ls.filter((l) => p.only!.has(l.row));
    if (find) ls = ls.filter((l) => columns.some((c) => choiceLabel(c, l.cells[c.id] ?? "").toLowerCase().includes(find)));
    if (sort) {
      const c = col(sort.id), k = (l: GridLine) => l.cells[sort.id] ?? "";
      ls = [...ls].sort((a, b) => {
        const x = k(a), y = k(b);
        if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1; // blanks last, both ways
        return (c?.kind === "number" ? Number(x) - Number(y) || 0 : x.localeCompare(y, "en", { numeric: true })) * (sort.down ? -1 : 1);
      });
    }
    return ls.map((l) => l.row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, sort, find, p.onlyFlagged, p.only, p.lines.length, columns.length]);
  const byRow = useMemo(() => new Map(p.lines.map((l) => [l.row, l])), [p.lines]);
  const narrowed = Object.keys(filters).length > 0 || !!find || !!p.onlyFlagged || !!p.only;
  const shown: GridLine[] = useMemo(() => {
    const ls = order.flatMap((r) => byRow.get(r) ?? []);
    return narrowed || p.fixed ? ls : [...ls, { row: p.nextRow, cells: {} }]; // the empty line would be hidden by the filter as soon as it is used
  }, [order, byRow, narrowed, p.nextRow, p.fixed]);
  const last = shown.length - 1;
  const clamp = (q: Pos): Pos => ({ r: Math.max(0, Math.min(last, q.r)), c: Math.max(0, Math.min(columns.length - 1, q.c)) });
  const at = clamp(cur), an = clamp(anchor);
  const sel = { r1: Math.min(at.r, an.r), r2: Math.max(at.r, an.r), c1: Math.min(at.c, an.c), c2: Math.max(at.c, an.c) };
  const line = shown[at.r], col = columns[at.c];

  const lefts = useMemo(() => { let x = NUM_W; return columns.map((c) => { const l = x; x += c.width; return l; }); }, [columns]);
  const width = (lefts.at(-1) ?? NUM_W) + (columns.at(-1)?.width ?? 0);
  const HEAD = 40;
  let pins = Math.min(p.pin ?? 0, columns.length);
  while (pins > 0 && lefts[pins - 1] + columns[pins - 1].width > view.w * 0.45) pins--;
  const pinEnd = pins ? lefts[pins - 1] + columns[pins - 1].width : NUM_W;
  const stick = (c: number): CSSProperties => (c < pins ? { position: "sticky", left: lefts[c], zIndex: 1, ...(c === pins - 1 ? { borderRight: "2px solid #b9b9b0" } : {}) } : {});

  useEffect(() => {
    const el = box.current!;
    const f = () => setView({ top: el.scrollTop, h: el.clientHeight, w: el.clientWidth });
    const o = new ResizeObserver(f);
    o.observe(el); el.addEventListener("scroll", f, { passive: true }); f();
    return () => { o.disconnect(); el.removeEventListener("scroll", f); };
  }, []);
  const show = (q: Pos) => {
    const el = box.current;
    if (!el) return;
    const y = q.r * H, x = lefts[q.c] ?? 0, w = columns[q.c]?.width ?? 0;
    if (y < el.scrollTop) el.scrollTop = y; else if (y + H + HEAD > el.scrollTop + el.clientHeight - 14) el.scrollTop = y + H + HEAD - el.clientHeight + 14;
    if (q.c < pins) return;
    if (x - pinEnd < el.scrollLeft) el.scrollLeft = x - pinEnd; else if (x + w > el.scrollLeft + el.clientWidth - 14) el.scrollLeft = x + w - el.clientWidth + 14;
  };
  const go = (q: Pos, extend = false) => { const n = clamp(q); setCur(n); if (!extend) setAnchor(n); show(n); };

  const chosen = shown.slice(sel.r1, sel.r2 + 1).filter((l) => byRow.has(l.row)).map((l) => l.row);
  const chosenKey = chosen.join();
  const { onSelect } = p;
  useEffect(() => { onSelect?.(chosenKey ? chosenKey.split(",").map(Number) : []); }, [chosenKey, onSelect]);
  useEffect(() => {
    if (!p.goTo) return;
    const r = shown.findIndex((l) => l.row === p.goTo!.row);
    if (r >= 0) go({ r, c: p.goTo.id ? Math.max(0, columns.findIndex((c) => c.id === p.goTo!.id)) : at.c });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.goTo]);

  const open = (c: GridColumn | undefined, l: GridLine | undefined): boolean => !!c && !!l && c.group !== "out" && !c.off?.(l.cells);

  /* ------------------------------------------------ typing ------------------------------------------------ */
  const options = (c: GridColumn, text: string, all: boolean): GridChoice[] => {
    let ch = c.choices ?? [];
    if (c.free || c.group === "own") { // what is already used in the column is offered too
      const used = [...new Set(p.lines.map((l) => l.cells[c.id]).filter((v): v is string => !!v && !ch.some((x) => x.value === v)))].slice(0, 200);
      ch = c.kind === "number" ? ch : [...ch, ...used.map((v) => ({ value: v, label: v }))];
    }
    if (all || !text) return ch;
    const t = text.toLowerCase(), starts = ch.filter((x) => x.label.toLowerCase().startsWith(t) || x.value.toLowerCase().startsWith(t));
    return [...starts, ...ch.filter((x) => !starts.includes(x) && x.label.toLowerCase().includes(t))];
  };
  const hasMenu = (c: GridColumn) => !!c.choices || c.kind === "list" || c.group === "own";
  /** `key`: the character that started it, which replaces the old value. */
  const begin = (key?: string, menu = false) => {
    if (!open(col, line)) return;
    const text = key ?? choiceLabel(col, line.cells[col.id] ?? "");
    const all = key === undefined;
    const opts = options(col, text, all);
    show(at);
    setEdit({ text, all, menu: menu || (key !== undefined && hasMenu(col)), hi: col.free || col.group === "own" ? -1 : Math.max(key === undefined ? opts.findIndex((o) => o.label === text) : 0, -1) });
  };
  useEffect(() => { if (edit) { const i = input.current; if (i && document.activeElement !== i) { i.focus(); if (edit.all) i.select(); else i.setSelectionRange(i.value.length, i.value.length); } } }, [edit]);
  const finish = (move?: Pos, pick?: string) => {
    const e = editRef.current;
    if (!e || !line) return;
    const opts = e.menu ? options(col, e.text, e.all) : [];
    const typed = e.text.trim();
    // An empty field clears the cell, unless a choice was marked with the arrow keys or the mouse.
    const value = pick ?? (e.hi >= 0 && opts[e.hi] && (typed !== "" || e.all) ? opts[e.hi].value : typed);
    setEdit(null);
    const old = line.cells[col.id] ?? "";
    if (value !== old && value !== choiceLabel(col, old)) p.onEdit([{ row: line.row, id: col.id, value }], true);
    box.current?.focus({ preventScroll: true });
    if (move) go(move);
  };
  const stop = () => { setEdit(null); box.current?.focus({ preventScroll: true }); };

  /* -------------------------------------------- clear, copy, paste, fill ------------------------------------------- */
  const cellsOf = (r1: number, r2: number, c1: number, c2: number) => shown.slice(r1, r2 + 1).map((l) => columns.slice(c1, c2 + 1).map((c) => ({ l, c })));
  const clear = () => { const e = cellsOf(sel.r1, sel.r2, sel.c1, sel.c2).flat().filter(({ l, c }) => c.group !== "out" && l.cells[c.id]).map(({ l, c }) => ({ row: l.row, id: c.id, value: "" })); if (e.length) p.onEdit(e, false); };
  const copyText = () => cellsOf(sel.r1, sel.r2, sel.c1, sel.c2).map((r) => r.map(({ l, c }) => { const v = l.cells[c.id] ?? ""; return /[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join("\t")).join("\n");
  const paste = (text: string) => {
    const block = parseTsv(text);
    if (block.length === 0) return;
    // One copied cell fills the whole selection; a block starts at its top left corner and may run past the end of the list.
    const single = block.length === 1 && block[0].length === 1;
    const rows = single ? sel.r2 - sel.r1 + 1 : block.length, cols = single ? sel.c2 - sel.c1 + 1 : Math.max(...block.map((b) => b.length));
    const edits: GridEdit[] = [];
    for (let i = 0; i < rows; i++) {
      const l = shown[sel.r1 + i];
      if (!l && narrowed) break;
      const row = l?.row ?? p.nextRow + (sel.r1 + i - last);
      for (let j = 0; j < cols; j++) {
        const c = columns[sel.c1 + j], v = single ? block[0][0] : block[i][j];
        if (c && c.group !== "out" && v !== undefined) edits.push({ row, id: c.id, value: v });
      }
    }
    if (edits.length) p.onEdit(edits, false);
    const end = { r: Math.min(sel.r1 + rows - 1, sel.r1 + 5000), c: Math.min(sel.c1 + cols - 1, columns.length - 1) };
    setAnchor({ r: sel.r1, c: sel.c1 }); setCur(end);
  };
  const fillTo = (to: number, series: boolean) => {
    const n = sel.r2 - sel.r1 + 1, edits: GridEdit[] = [];
    for (let r = sel.r2 + 1; r <= to; r++) for (let c = sel.c1; c <= sel.c2; c++) {
      const cc = columns[c], l = shown[r];
      if (!open(cc, l)) continue;
      const v = shown[sel.r1 + ((r - sel.r1) % n)].cells[cc.id] ?? "";
      const m = series && cc.series && n === 1 ? v.match(/^(.*?)(\d+)$/) : null;
      edits.push({ row: l.row, id: cc.id, value: m ? `${m[1]}${String(Number(m[2]) + r - sel.r2).padStart(m[2].length, "0")}` : v });
    }
    if (edits.length) p.onEdit(edits, false);
    setAnchor({ r: sel.r1, c: sel.c1 }); setCur({ r: to, c: sel.c2 });
  };
  const fillDown = () => { // Ctrl+D: the first row of the selection into the others
    if (sel.r1 === sel.r2) return;
    p.onEdit(cellsOf(sel.r1 + 1, sel.r2, sel.c1, sel.c2).flat().filter(({ l, c }) => open(c, l)).map(({ l, c }) => ({ row: l.row, id: c.id, value: shown[sel.r1].cells[c.id] ?? "" })), false);
  };

  /* ------------------------------------------------ keys ------------------------------------------------ */
  function key(e: KE) {
    if (edit) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key;
    const run = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); };
    const page = Math.max(1, Math.floor((view.h - HEAD) / H) - 1);
    const step: Record<string, Pos> = {
      ArrowUp: { r: mod ? 0 : at.r - 1, c: at.c }, ArrowDown: { r: mod ? last : at.r + 1, c: at.c }, ArrowLeft: { r: at.r, c: mod ? 0 : at.c - 1 }, ArrowRight: { r: at.r, c: mod ? columns.length - 1 : at.c + 1 },
      PageUp: { r: at.r - page, c: at.c }, PageDown: { r: at.r + page, c: at.c }, Home: { r: mod ? 0 : at.r, c: 0 }, End: { r: mod ? last : at.r, c: columns.length - 1 },
    };
    if (e.altKey && k === "ArrowDown") return run(() => begin(undefined, true));
    if (step[k]) return run(() => go(step[k], e.shiftKey));
    if (mod) {
      const l = k.toLowerCase();
      if (l === "a") run(() => { setAnchor({ r: 0, c: 0 }); setCur({ r: last, c: columns.length - 1 }); });
      else if (l === "d") run(fillDown);
      else if (l === "z") run(e.shiftKey ? p.onRedo : p.onUndo); else if (l === "y") run(p.onRedo);
      return;
    }
    if (k === "Enter" || k === "F2") run(() => (open(col, line) ? begin(undefined, col.kind === "list" && !col.free) : go({ r: at.r + 1, c: at.c })));
    else if (k === "Tab") { if ((e.shiftKey && at.c === 0 && at.r === 0) || (!e.shiftKey && at.r === last && at.c === columns.length - 1)) return; run(() => go(nextCell(e.shiftKey ? -1 : 1))); }
    else if (k === "Delete" || k === "Backspace") run(clear);
    else if (k === "Escape") { if (sel.r1 !== sel.r2 || sel.c1 !== sel.c2) run(() => setAnchor(at)); }
    else if (k.length === 1 && !e.altKey) run(() => begin(k === " " ? "" : k));
  }
  function nextCell(d: 1 | -1): Pos { const c = at.c + d; return c < 0 ? { r: at.r - 1, c: columns.length - 1 } : c >= columns.length ? { r: at.r + 1, c: 0 } : { r: at.r, c }; }
  /** After the last cell to fill in, Tab goes to the start of the next row, past the calculated columns. */
  function nextEntry(): Pos { for (let c = at.c + 1; c < columns.length; c++) if (open(columns[c], line)) return { r: at.r, c }; return { r: at.r + 1, c: 0 }; }
  function editKey(e: KE<HTMLInputElement>) {
    if (!edit) return;
    e.stopPropagation();
    const n = edit.menu ? options(col, edit.text, edit.all).length : 0;
    if (e.key === "Escape") { e.preventDefault(); stop(); }
    else if (e.key === "Enter") { e.preventDefault(); finish({ r: at.r + (e.shiftKey ? -1 : 1), c: at.c }); }
    else if (e.key === "Tab") { e.preventDefault(); finish(e.shiftKey ? nextCell(-1) : nextEntry()); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hasMenu(col)) { e.preventDefault(); if (!edit.menu) setEdit({ ...edit, menu: true }); else setEdit({ ...edit, hi: Math.max(0, Math.min(n - 1, edit.hi + (e.key === "ArrowDown" ? 1 : -1))) }); }
  }

  /* ------------------------------------------------ mouse ------------------------------------------------ */
  const posOf = (e: { clientX: number; clientY: number }): Pos => {
    const b = box.current!, r = b.getBoundingClientRect(), near = e.clientX - r.left, x = near < pinEnd ? near : near + b.scrollLeft, y = e.clientY - r.top + b.scrollTop - HEAD;
    let c = lefts.findIndex((l, i) => x < l + columns[i].width);
    if (c < 0) c = columns.length - 1;
    return clamp({ r: Math.floor(y / H), c });
  };
  function down(e: PE) {
    const t = e.target as HTMLElement;
    if (e.button !== 0 || t.closest("input,.sg-menu,.sg-head")) return;
    if (editRef.current) finish();
    box.current!.focus({ preventScroll: true });
    if (t.closest(".sg-fill")) { drag.current = "fill"; setFill(sel.r2); }
    else if (t.closest(".sg-n")) { const r = posOf(e).r; drag.current = "rows"; setCur({ r, c: columns.length - 1 }); setAnchor({ r: e.shiftKey ? an.r : r, c: 0 }); }
    else if (t.closest(".sg-c")) { const q = posOf(e); if (t.closest(".sg-dd")) { setCur(q); setAnchor(q); setTimeout(() => arrow.current?.(), 0); e.preventDefault(); return; } drag.current = "cells"; setCur(q); if (!e.shiftKey) setAnchor(q); }
    else return;
    if (e.pointerType === "mouse") { e.preventDefault(); box.current!.setPointerCapture(e.pointerId); } else drag.current = null; // touch scrolls
  }
  const arrow = useRef<(() => void) | null>(null);
  arrow.current = () => begin(undefined, true);
  function moved(e: PE) {
    if (!drag.current) return;
    const b = box.current!, r = b.getBoundingClientRect();
    if (e.clientY > r.bottom - 12) b.scrollTop += H; else if (e.clientY < r.top + HEAD) b.scrollTop -= H;
    const q = posOf(e);
    if (drag.current === "fill") setFill(Math.max(sel.r2, q.r)); else setCur(drag.current === "rows" ? { r: q.r, c: columns.length - 1 } : q);
  }
  function up() { if (drag.current === "fill" && fill !== null && fill > sel.r2) fillTo(fill, true); drag.current = null; setFill(null); }

  /* ------------------------------------------------ drawing ------------------------------------------------ */
  const r0 = Math.max(0, Math.floor(view.top / H) - 6), r1 = Math.min(shown.length, Math.ceil((view.top + view.h) / H) + 6);
  const groups: { g: GridColumn["group"]; w: number }[] = [];
  for (const c of columns) { const g = groups.at(-1); if (g?.g === c.group) g.w += c.width; else groups.push({ g: c.group, w: c.width }); }
  const opts = edit?.menu && col ? options(col, edit.text, edit.all) : [];
  const cellBox = edit && box.current ? (() => { const b = box.current!.getBoundingClientRect(); return { x: b.left + lefts[at.c] - (at.c < pins ? 0 : box.current!.scrollLeft), y: b.top + HEAD + at.r * H - box.current!.scrollTop }; })() : null;
  const headCol = head && columns.find((c) => c.id === head.id);
  const values = headCol ? [...new Set(p.lines.map((l) => l.cells[headCol.id] ?? ""))].sort((a, b) => a.localeCompare(b, "en", { numeric: true })) : [];
  const wasCols = useMemo(() => new Set(p.lines.flatMap((l) => Object.keys(l.was ?? {}))), [p.lines]);
  const [over, setOver] = useState(false);
  const file = (e: DE) => !!p.onFile && e.dataTransfer.types.includes("Files");
  const cellId = (r: number, c: number) => `sg-${p.label.replace(/\W/g, "")}-${r}-${c}`;

  return (
    <>
      {(Object.keys(filters).length > 0 || sort) && (
        <div className="sg-note">
          {Object.entries(filters).map(([id, v]) => { const c = columns.find((x) => x.id === id); return <button key={id} type="button" title="Remove this filter" onClick={() => setFilters((f) => { const n = { ...f }; delete n[id]; return n; })}>{c?.title}: {c && v !== "" ? choiceLabel(c, v) : "(blank)"} ✕</button>; })}
          {sort && <button type="button" title="Back to the order of the list" onClick={() => setSort(null)}>Sorted by {columns.find((c) => c.id === sort.id)?.title} {sort.down ? "↓" : "↑"} ✕</button>}
          <span>{narrowed ? `${shown.length} of ${p.lines.length} rows. ` : ""}Sorting and filters change the view only, not the list.</span>
        </div>
      )}
      <div style={{ position: "relative" }}
        onDragOver={(e) => { if (file(e)) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        onDrop={(e) => { if (!file(e)) return; e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) p.onFile!(f); }}>
      {over && <div className="sg-over">Drop the Excel file to update this table</div>}
      <div
        ref={box} className="sg" role="grid" tabIndex={0} aria-label={p.label} aria-rowcount={shown.length + 1} aria-colcount={columns.length} aria-multiselectable aria-activedescendant={line ? cellId(at.r, at.c) : undefined} style={{ height: p.height }}
        onKeyDown={key} onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={() => { drag.current = null; setFill(null); }}
        onDoubleClick={(e) => { if ((e.target as HTMLElement).closest(".sg-c")) begin(undefined, col.kind === "list"); }}
        onCopy={(e) => { if (!edit) { e.preventDefault(); e.clipboardData.setData("text/plain", copyText()); } }}
        onCut={(e) => { if (!edit) { e.preventDefault(); e.clipboardData.setData("text/plain", copyText()); clear(); } }}
        onPaste={(e) => { if (!edit) { e.preventDefault(); paste(e.clipboardData.getData("text/plain")); } }}
      >
        <div className="sg-in" style={{ width, height: HEAD + shown.length * H }}>
          <div className="sg-head" style={{ width }}>
            <div className="sg-r" aria-hidden><div className="sg-h sg-corner" style={{ width: NUM_W }} />{groups.map((g, i) => <div key={i} className={`sg-h sg-g-${g.g}`} style={{ width: g.w }}>{p.groupTitles[g.g]}</div>)}</div>
            <div className="sg-r" role="row"><div className="sg-h sg-corner" style={{ width: NUM_W }}>#</div>
              {columns.map((c, ci) => (
                <div key={c.id} role="columnheader" className={`sg-h${wasCols.has(c.id) ? " was" : ""}`} style={{ width: c.width, ...stick(ci) }} title={c.title}><span>{c.title}</span>
                  <button type="button" tabIndex={-1} aria-label={`Sort or filter ${c.title}`} className={filters[c.id] !== undefined || sort?.id === c.id ? "on" : undefined} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHead(head?.id === c.id ? null : { id: c.id, x: r.left, y: r.bottom }); }}>▾</button>
                </div>
              ))}
            </div>
          </div>
          {shown.slice(r0, r1).map((l, i) => {
            const r = r0 + i, isNew = !byRow.has(l.row);
            return (
              <div key={l.row} role="row" aria-rowindex={r + 2} data-line={l.row} className={`sg-r sg-l${l.muted ? " mute" : ""}${l.fresh ? " fresh" : ""}`} style={{ top: HEAD + r * H, width }}>
                <div className={`sg-n${r >= sel.r1 && r <= sel.r2 ? " on" : ""}${l.fresh || l.was ? " was" : ""}`} role="rowheader" style={{ width: NUM_W }} title={isNew ? "Type in this line to add a row" : `Row ${r + 1}`}>{isNew ? "+" : r + 1}</div>
                {columns.map((c, ci) => {
                  const v = l.cells[c.id] ?? "", off = !isNew && c.off?.(l.cells), flag = l.flags?.[c.id], here = r === at.r && ci === at.c, was = l.was?.[c.id];
                  const inSel = r >= sel.r1 && r <= sel.r2 && ci >= sel.c1 && ci <= sel.c2, inFill = fill !== null && r > sel.r2 && r <= fill && ci >= sel.c1 && ci <= sel.c2;
                  const label = choiceLabel(c, v);
                  return (
                    <div key={c.id} id={cellId(r, ci)} role="gridcell" aria-selected={inSel} aria-readonly={c.group === "out" || undefined} aria-invalid={flag ? true : undefined} data-col={c.id} title={was !== undefined ? `Before: ${choiceLabel(c, was) || "(blank)"}${flag ? `. ${flag}` : ""}` : flag ? `${label ? `${label}: ` : ""}${flag}` : label.length * 7 > c.width - 20 ? label : undefined}
                      className={`sg-c ${c.group}${c.kind === "number" ? " n" : ""}${off ? " off" : ""}${flag ? " flag" : ""}${was !== undefined ? " was" : ""}${inSel && !here ? " sel" : ""}${inFill ? " fill" : ""}${here ? " here" : ""}${v === "" && label ? " auto" : ""}${c.layout ? " lay" : ""}${l.took?.has(c.id) ? " took" : ""}`} style={{ width: c.width, ...stick(ci) }}>
                      <span>{isNew && ci === 0 ? <i>Type or paste here</i> : off || (isNew && v === "") ? "" : label || (l.hints?.[c.id] ? <em>{l.hints[c.id]}</em> : "")}</span>
                      {hasMenu(c) && !off && c.group !== "out" && <b className="sg-dd" aria-hidden>▾</b>}
                      {fill === null && r === sel.r2 && ci === sel.c2 && !edit && !isNew && c.group !== "out" && <u className="sg-fill" title="Drag down to fill" aria-hidden />}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {edit && line && col && (
            <input ref={input} className={`sg-input${col.kind === "number" ? " n" : ""}`} aria-label={`${col.title}, row ${at.r + 1}`} style={{ left: lefts[at.c] + (at.c < pins ? box.current?.scrollLeft ?? 0 : 0), top: HEAD + at.r * H, width: col.width, height: H }}
              value={edit.text} onChange={(e) => setEdit({ text: e.target.value, menu: hasMenu(col), all: false, hi: col.free || col.group === "own" ? -1 : 0 })} onKeyDown={editKey} onBlur={() => finish()} autoComplete="off" spellCheck={false} />
          )}
        </div>
      </div>
      </div>
      {edit?.menu && opts.length > 0 && cellBox && (
        <Pop x={cellBox.x} y={cellBox.y + H} above={cellBox.y} min={col.width}>
          <div role="listbox" aria-label={col.title}>{opts.map((o, i) => <div key={o.value} role="option" aria-selected={i === edit.hi} onPointerDown={(e) => { e.preventDefault(); finish({ r: at.r, c: at.c }, o.value); }}>{o.label}</div>)}</div>
        </Pop>
      )}
      {head && headCol && <>
        <div style={{ position: "fixed", inset: 0, zIndex: 29 }} onPointerDown={() => setHead(null)} />
        <Pop x={head.x} y={head.y} above={head.y} min={190}>
          <div role="menu" aria-label={headCol.title} onKeyDown={(e) => { if (e.key === "Escape") setHead(null); }}>
            <button type="button" role="menuitem" onClick={() => { setSort({ id: headCol.id, down: false }); setHead(null); }}>Sort {headCol.kind === "number" ? "small to large" : "A to Z"}</button>
            <button type="button" role="menuitem" onClick={() => { setSort({ id: headCol.id, down: true }); setHead(null); }}>Sort {headCol.kind === "number" ? "large to small" : "Z to A"}</button>
            {headCol.menu?.map((m) => <button key={m.label} type="button" role="menuitem" onClick={() => { setHead(null); m.run(); }}>{m.label}</button>)}
            <div className="sg-cap">Show only</div>
            <button type="button" role="menuitem" onClick={() => { setFilters((f) => { const n = { ...f }; delete n[headCol.id]; return n; }); setHead(null); }}>(all)</button>
            {values.slice(0, 200).map((v) => <button key={v} type="button" role="menuitem" onClick={() => { setFilters((f) => ({ ...f, [headCol.id]: v })); setHead(null); }}>{filters[headCol.id] === v ? "✓ " : ""}{v === "" ? "(blank)" : choiceLabel(headCol, v)}</button>)}
          </div>
        </Pop>
      </>}
    </>
  );
}

/** A small menu under a cell, or above it when there is no room below. */
function Pop({ x, y, above, min, children }: { x: number; y: number; above: number; min: number; children: ReactNode }) {
  const up = y > window.innerHeight - 200 && above > 260;
  return <div className="sg-menu" onMouseDown={(e) => e.preventDefault()} style={{ left: Math.max(4, Math.min(x, window.innerWidth - min - 24)), minWidth: min, maxHeight: Math.max(120, Math.min(280, up ? above - 8 : window.innerHeight - y - 8)), ...(up ? { bottom: window.innerHeight - above } : { top: y }) }}>{children}</div>;
}

/** Text copied from Excel: tabs and line ends, cells with either of them in quotes. */
export function parseTsv(text: string): string[][] {
  const out: string[][] = [[]];
  let cell = "", quoted = false, start = true;
  const t = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (t === "") return [];
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c === "\n" ? " " : c; }
    else if (c === '"' && start) { quoted = true; start = false; }
    else if (c === "\t" || c === "\n") { out.at(-1)!.push(cell); cell = ""; start = true; if (c === "\n") out.push([]); }
    else { cell += c; start = false; }
  }
  out.at(-1)!.push(cell);
  return out;
}
