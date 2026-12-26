"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

/** The layouts the user can switch between (buttons in the top bar). All of them show the same data. */
export type ViewKey = "classic" | "a" | "b" | "c";
export const VIEWS: { key: ViewKey; label: string; title: string }[] = [
  { key: "classic", label: "Classic", title: "The original layout" },
  { key: "a", label: "A · Guided", title: "Work-order sidebar with status badges, project bar, dashboard, one Export menu, search (Ctrl+K)" },
  { key: "b", label: "B · Drawing workspace", title: "As A, with the sidebar hidden (point at ☰) and an SLD workspace: set list, zoom and pan, tabs, options panel" },
  { key: "c", label: "C · Tabbed pages", title: "As A, with tabs (Result / Settings, Drawings / BOQ matrix / Notes) on the long pages" },
];
export const isViewKey = (v: unknown): v is ViewKey => v === "classic" || v === "a" || v === "b" || v === "c";

/** Downloads started from the Export menu. The SLD ones are run by the SLD page (they need its model). */
export type ExportKind = "sld-pdf" | "breaker" | "load" | "equipment";

export interface ExportItem { id: string; icon: string; label: string; fmt: string; needs: "list" | "imcc" }
export const EXPORT_ITEMS: ExportItem[] = [
  { id: "sld-pdf", icon: "📐", label: "SLD, all sets", fmt: "PDF · A3", needs: "list" },
  { id: "breaker", icon: "📑", label: "Breaker and CT schedule", fmt: "Excel", needs: "list" },
  { id: "load", icon: "📑", label: "Motor and feeder schedule", fmt: "Excel", needs: "list" },
  { id: "equipment", icon: "📑", label: "Panel schedule, equipment, BOQ", fmt: "Excel", needs: "list" },
  { id: "transformers", icon: "🔌", label: "Transformer sizing report", fmt: "Excel", needs: "list" },
  { id: "mcc", icon: "🗄️", label: "MCC load list / breaker selection", fmt: "Excel", needs: "list" },
  { id: "bom", icon: "📋", label: "BOM", fmt: "Excel", needs: "list" },
  { id: "imcc", icon: "🧩", label: "IMCC design", fmt: "Excel", needs: "imcc" },
];

export interface PageInfo { href: string; label: string; section: string; keywords: string }
export const PAGES: PageInfo[] = [
  { href: "/", label: "Projects", section: "Overview", keywords: "home start departments ecr open save file practice" },
  { href: "/ecr", label: "ECR", section: "Overview", keywords: "electrical control room panels pmcc imcc transformers trafo supply report" },
  { href: "/dashboard", label: "Dashboard", section: "Overview", keywords: "summary open items load list files method standards" },
  { href: "/load-list", label: "Load list", section: "Inputs", keywords: "sheet excel grid edit rows columns loads pmcc imcc type paste" },
  { href: "/equipment", label: "Equipment", section: "Inputs", keywords: "nameplate datasheet make transformer panel vector impedance dimensions layout checked" },
  { href: "/connections", label: "Connections", section: "Inputs", keywords: "trace supply source upstream downstream feeds fed from bus switched off outage" },
  { href: "/library", label: "Library", section: "Inputs", keywords: "standard equipment make model entry own fields" },
  { href: "/design-basis", label: "Design basis", section: "Inputs", keywords: "settings assumptions voltage multiplier starting mpcb ct profinet incomer" },
  { href: "/transformers", label: "Transformer sizing", section: "Sizing", keywords: "kva sets incomer bus coupler loading" },
  { href: "/imcc", label: "IMCC design", section: "Sizing", keywords: "imcc incomer acb" },
  { href: "/mcc-load-list", label: "MCC / breakers", section: "Selection", keywords: "load list selection mccb acb mpcb breaker" },
  { href: "/sld", label: "Single-line diagram", section: "Outputs", keywords: "sld drawing ct relay boq matrix schedule svg png pdf" },
  { href: "/editor", label: "SLD editor", section: "Outputs", keywords: "draw edit symbols library busbar project connect 33 kv" },
  { href: "/bom", label: "BOM", section: "Outputs", keywords: "bill of materials class" },
  { href: "/load-flow", label: "Load flow", section: "Later", keywords: "analysis draft" },
  { href: "/format/pmcc", label: "PMCC input format", section: "Help", keywords: "load list format columns" },
  { href: "/format/imcc", label: "IMCC input format", section: "Help", keywords: "load list format columns" },
];
export const pageOf = (path: string): PageInfo | undefined => PAGES.find((p) => p.href === path);

const pastel = { blue: "#DDEBFA", blueBorder: "#B9D2EE", green: "#D5EFDD", greenBorder: "#A9D6B8", sand: "#F3F3F1", line: "#E1E0D9" };

/** Top bar: ☰ for the sidebar, where you are, project chips, the view switch, search and the Export menu. */
export function TopBar(p: {
  view: ViewKey; setView: (v: ViewKey) => void; pmcc?: string; imcc?: string;
  onSearch: () => void; onExport: (id: string) => void; hasList: boolean; hasImcc: boolean;
  /** Project, ECR and panels in use, with their switches. */
  place?: ReactNode;
  page?: PageInfo; chips: { text: string; tone: Badge["tone"] }[];
  navShown: boolean; onPeek: () => void; onUnpin?: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const modern = p.view !== "classic";
  const chip: CSSProperties = { borderRadius: 12, padding: "1px 8px", fontSize: 12, border: `1px solid ${pastel.blueBorder}`, background: "#EEF4FB", maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  // The bar stays in view and wraps on a narrow screen: its height (--top) places the sidebar and sizes the pages that fill the window.
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bar.current; if (!el) return;
    const o = new ResizeObserver(() => document.documentElement.style.setProperty("--top", `${el.offsetHeight}px`));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined); // the mouse only passing over ☰ does not open it
  return (
    <header ref={bar} style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 10px", borderBottom: `1px solid ${pastel.line}`, background: "#fff", position: "sticky", top: 0, zIndex: 15, flexWrap: "wrap", rowGap: 3 }}>
      <button
        type="button" data-nav-button aria-label={p.onUnpin ? "Hide sidebar" : "Show sidebar"} aria-expanded={p.navShown} title={p.onUnpin ? "Unpin and hide the sidebar" : undefined}
        onClick={p.onUnpin ?? p.onPeek} onDragEnter={p.onPeek}
        onMouseEnter={() => { wait.current = setTimeout(p.onPeek, 120); }} onMouseLeave={() => clearTimeout(wait.current)} onMouseDown={() => clearTimeout(wait.current)}
        style={{ width: 34, padding: 0, fontSize: 18, lineHeight: "24px" }}
      >☰</button>
      {p.place ? <Link href="/" title="Open Power Design: all projects" aria-label="All projects" style={{ textDecoration: "none" }}>⚡</Link> : <b style={{ fontSize: 14 }}>⚡ Open Power Design</b>}
      {p.place}
      {p.page && <Crumb info={p.page} chips={p.chips} short={!!p.place} />}
      {modern && !p.place && p.pmcc && <span style={chip} title={`PMCC load list: ${p.pmcc}`}>PMCC ✓</span>}
      {modern && !p.place && p.imcc && <span style={{ ...chip, background: "#E3F4F1", borderColor: "#9FD3CA" }} title={`IMCC load list: ${p.imcc}`}>IMCC ✓</span>}
      <span style={{ flex: 1 }} />
      <span role="group" aria-label="Layout view" style={{ display: "inline-flex", gap: 4 }}>
        {VIEWS.map((v) => (
          <button
            key={v.key} type="button" title={v.title} aria-pressed={p.view === v.key} onClick={() => p.setView(v.key)}
            style={{ padding: "1px 7px", borderRadius: 14, fontSize: 13, fontWeight: p.view === v.key ? 700 : 400, background: p.view === v.key ? "#B5EAD7" : "#F3F3F1", border: `1px solid ${p.view === v.key ? "#7fc9ac" : "#d6d5cd"}`, color: "#222" }}
          >{v.label}</button>
        ))}
      </span>
      {modern && (
        <>
          <button type="button" onClick={p.onSearch} title="Search pages and downloads (Ctrl+K)" style={{ width: 84, padding: "3px 6px", textAlign: "left", background: pastel.sand, border: `1px solid ${pastel.line}`, color: "#898781" }}>🔍 Ctrl+K</button>
          <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" style={{ background: pastel.green, borderColor: pastel.greenBorder, fontWeight: 600 }}>⬇ Export ▾</button>
          {menu && (
            <>
              <div onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 20 }} />
              <div role="menu" aria-label="Export" style={{ position: "absolute", right: 12, top: "100%", width: 330, background: "#fff", border: "1px solid #d6d5cd", borderRadius: 10, boxShadow: "0 6px 20px rgba(0,0,0,.2)", padding: 6, zIndex: 21 }}>
                {EXPORT_ITEMS.map((it) => {
                  const off = it.needs === "imcc" ? !p.hasImcc : !p.hasList;
                  return (
                    <button
                      key={it.id} type="button" role="menuitem" disabled={off}
                      title={off ? (it.needs === "imcc" ? "Add an IMCC load list first" : "Add a load list first") : `Download: ${it.label}`}
                      onClick={() => { setMenu(false); p.onExport(it.id); }}
                      style={{ display: "flex", gap: 8, width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "6px 8px", borderRadius: 6 }}
                    ><span aria-hidden>{it.icon}</span><span>{it.label}</span><small style={{ marginLeft: "auto", color: "#898781" }}>{it.fmt}</small></button>
                  );
                })}
                <div style={{ fontSize: 11, color: "#898781", padding: "4px 8px" }}>SVG / PNG of one set: on the SLD page.</div>
              </div>
            </>
          )}
        </>
      )}
    </header>
  );
}

/** Ctrl+K palette: jump to a page or start a download. */
export function Palette({ onClose, onGo, onExport, hasList, hasImcc }: { onClose: () => void; onGo: (href: string) => void; onExport: (id: string) => void; hasList: boolean; hasImcc: boolean }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const entries = useMemo(() => {
    const all = [
      ...PAGES.map((pg) => ({ key: pg.href, text: `${pg.label}`, hint: pg.section, hay: `${pg.label} ${pg.section} ${pg.keywords}`.toLowerCase(), run: () => onGo(pg.href), off: false })),
      ...EXPORT_ITEMS.map((it) => ({ key: `x-${it.id}`, text: `Download: ${it.label}`, hint: it.fmt, hay: `download export ${it.label} ${it.fmt}`.toLowerCase(), run: () => onExport(it.id), off: it.needs === "imcc" ? !hasImcc : !hasList })),
    ];
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((e) => terms.every((t) => e.hay.includes(t)));
  }, [q, onGo, onExport, hasList, hasImcc]);
  const go = (i: number) => { const e = entries[i]; if (e && !e.off) { onClose(); e.run(); } };
  return (
    <div role="dialog" aria-label="Search" onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.25)", zIndex: 40, display: "flex", justifyContent: "center", paddingTop: 90 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 520, maxWidth: "92vw", background: "#fff", borderRadius: 10, boxShadow: "0 10px 30px rgba(0,0,0,.3)", padding: 8, alignSelf: "flex-start" }}>
        <input
          ref={input} value={q} placeholder="Go to a page or start a download…" aria-label="Search pages and downloads"
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(entries.length - 1, s + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            else if (e.key === "Enter") go(sel);
          }}
          style={{ width: "100%", boxSizing: "border-box", padding: "7px 10px", fontSize: 15 }}
        />
        <div style={{ maxHeight: 320, overflow: "auto", marginTop: 6 }}>
          {entries.length === 0 && <div style={{ padding: 8, color: "#898781" }}>Nothing found.</div>}
          {entries.map((e, i) => (
            <div key={e.key} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => go(i)}
              style={{ display: "flex", padding: "6px 8px", borderRadius: 6, background: i === sel ? "#D6E6F7" : "transparent", opacity: e.off ? 0.45 : 1, cursor: e.off ? "not-allowed" : "pointer" }}>
              <span>{e.text}</span><small style={{ marginLeft: "auto", color: "#898781" }}>{e.hint}{e.off ? " · add a load list" : ""}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface Badge { text: string; tone: "ok" | "warn" | "mute" }
const TONES = { ok: { background: "#D5EFDD", color: "#006300" }, warn: { background: "#FFF1C9", color: "#8a5a00" }, mute: { background: "#E8E7E2", color: "#666" } };

/** The sidebar itself. Pinned: beside the page. Not pinned: over the page while the mouse (or the focus) is on ☰ or on it. It stays mounted when hidden, so that a file dialog opened from it still delivers its file. */
export function SideNav({ pinned, peek, setPeek, canPin, setPinned, children }: { pinned: boolean; peek: boolean; setPeek: (on: boolean) => void; canPin: boolean; setPinned: (on: boolean) => void; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const over = !pinned && peek;
  useEffect(() => {
    if (!over) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const inside = (e: Event) => { const x = e.target; return x instanceof Element && (!!nav.current?.contains(x) || !!x.closest("[data-nav-button]")); };
    let was = !!document.querySelector("[data-nav-button]:hover, nav:hover"); // opened by keyboard, touch or a message: it waits until the mouse has been on it
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (inside(e)) { was = true; clearTimeout(t); t = undefined; } else if (was && !t) t = setTimeout(() => setPeek(false), 300);
    };
    const down = (e: Event) => { if (!inside(e)) setPeek(false); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setPeek(false); };
    document.addEventListener("pointermove", move); document.addEventListener("pointerdown", down); document.addEventListener("keydown", key);
    return () => { clearTimeout(t); document.removeEventListener("pointermove", move); document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); };
  }, [over, setPeek]);
  return (
    <nav ref={nav} aria-label="Main" style={{ display: pinned || over ? "block" : "none", width: 236, flexShrink: 0, borderRight: `1px solid ${pastel.line}`, background: pastel.sand, padding: "4px 8px 8px", boxSizing: "border-box", overflowY: "auto", top: "var(--top, 34px)", height: "calc(100dvh - var(--top, 34px))",
      ...(pinned ? { position: "sticky" } : { position: "fixed", left: 0, zIndex: 16, boxShadow: "4px 0 16px rgba(0,0,0,.2)" }) }}>
      {canPin && <button type="button" aria-pressed={pinned} onClick={() => setPinned(!pinned)} title={pinned ? "Unpin: hide the sidebar; it pops up when you point at ☰" : "Pin: keep the sidebar beside the page"}
        style={{ float: "right", fontSize: 12, padding: "1px 8px", background: pinned ? "#B5EAD7" : "#fff" }}>📌 {pinned ? "Pinned" : "Pin"}</button>}
      {children}
    </nav>
  );
}

/** Work-order sidebar (views A, B, C). */
export function GuidedSidebar(p: {
  pathname: string; tree: ReactNode; inputBox: ReactNode;
  badges: Record<string, Badge | undefined>; autoFeeders: boolean; setAutoFeeders: (on: boolean) => void;
}) {
  const item = (href: string, icon: string, label: string, extra?: { tint?: boolean; muted?: boolean }) => {
    const active = p.pathname === href;
    const b = p.badges[href];
    return (
      <Link key={href} href={href} aria-current={active ? "page" : undefined} title={label}
        style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 8, textDecoration: "none", color: extra?.muted ? "#898781" : "#222", marginBottom: 1, boxSizing: "border-box",
          background: active ? (extra?.tint ? "#BFE6DF" : "#D6E6F7") : extra?.tint ? "#E3F4F1" : "transparent", borderLeft: `4px solid ${active ? (extra?.tint ? "#009688" : "#4A86C5") : "transparent"}`, fontWeight: active ? 600 : 400 }}>
        <span aria-hidden>{icon}</span>
        <span>{label}</span>
        {b && <span style={{ marginLeft: "auto", fontSize: 11, borderRadius: 9, padding: "1px 7px", ...TONES[b.tone] }}>{b.text}</span>}
      </Link>
    );
  };
  const head = (t: string) => <div style={{ fontSize: 10.5, letterSpacing: 0.6, textTransform: "uppercase", color: "#898781", padding: "7px 6px 1px" }}>{t}</div>;
  return (
    <>
      <div style={{ clear: "right" }} />
      {p.tree}
      {item("/dashboard", "🏠", "Dashboard")}
      {head("1 · Inputs")}
      <div style={{ marginBottom: 6 }}>{p.inputBox}</div>
      {item("/load-list", "🧾", "Load list")}
      {item("/equipment", "🗂️", "Equipment")}
      {item("/connections", "🔗", "Connections")}
      {item("/library", "📚", "Library")}
      {item("/design-basis", "⚙️", "Design basis")}
      {head("2 · Sizing")}
      {item("/transformers", "🔌", "Transformer sizing")}
      {item("/imcc", "🧩", "IMCC design", { tint: true })}
        <button type="button" role="switch" aria-checked={p.autoFeeders} onClick={() => p.setAutoFeeders(!p.autoFeeders)} title={`Automatic PMCC feeders: ${p.autoFeeders ? "ON" : "OFF"}. ON: each IMCC incomer becomes an outgoing feeder of the PMCC load list.`}
          style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", fontSize: 12, background: "#E3F4F1", borderColor: "#9FD3CA", margin: "2px 0" }}>
          <span aria-hidden style={{ width: 10, height: 10, borderRadius: 5, background: p.autoFeeders ? "#43a047" : "#e53935" }} />Automatic PMCC feeders: <b>{p.autoFeeders ? "ON" : "OFF"}</b>
        </button>
      {head("3 · Selection")}
      {item("/mcc-load-list", "🗄️", "MCC load list / breakers")}
      {head("4 · Outputs")}
      {item("/sld", "📐", "Single-line diagram")}
      {item("/editor", "✏️", "SLD editor")}
      {item("/bom", "📋", "BOM")}
      {head("Later")}
      <div title="Cable schedule waits for your data (ampacity, derating, rules)" style={{ display: "flex", gap: 8, padding: "6px 8px", color: "#898781" }}><span aria-hidden>🔌</span><span>Cable schedule</span><span style={{ marginLeft: "auto", fontSize: 11, borderRadius: 9, padding: "1px 7px", ...TONES.mute }}>no data</span></div>
      {item("/load-flow", "⚡", "Load flow", { muted: true })}
      {head("Help")}
      {item("/format/pmcc", "📄", "PMCC input format")}
      {item("/format/imcc", "📄", "IMCC input format", { tint: true })}
    </>
  );
}

/** The selected tab of a page, remembered for this browser tab (as the load list is), so a reload keeps the place. */
export function useTab<T extends string>(page: string, keys: readonly T[], initial: T): [T, (k: T) => void] {
  const [tab, setTab] = useState<T>(initial);
  useEffect(() => {
    try {
      const v = sessionStorage.getItem(`opd:tab:${page}`) as T | null;
      if (v && keys.includes(v)) setTab(v);
    } catch { /* storage blocked: start on the first tab */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [tab, (k) => { setTab(k); try { sessionStorage.setItem(`opd:tab:${page}`, k); } catch { /* storage blocked */ } }];
}

/** Chooses the tab that a page opens with. */
export const presetTab = (page: string, k: string) => { try { sessionStorage.setItem(`opd:tab:${page}`, k); } catch { /* storage blocked */ } };

/** Tab bar (view C): active tab bold with a bottom accent; counts go in the label. Arrow keys, Home and End move between tabs. */
export function Tabs<T extends string>({ tabs, value, onChange, inline }: { tabs: { key: T; label: string; title?: string }[]; value: T; onChange: (k: T) => void; /** Sits in a toolbar. */ inline?: boolean }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.key === value);
    const n = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (n < 0) return;
    e.preventDefault();
    onChange(tabs[n].key);
    (e.currentTarget.children[n] as HTMLElement).focus();
  };
  return (
    <div role="tablist" onKeyDown={onKeyDown} style={{ display: "flex", flexWrap: "wrap", gap: 2, ...(inline ? {} : { borderBottom: `1px solid ${pastel.line}`, margin: "2px 0 8px" }) }}>
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" title={t.title} aria-selected={value === t.key} tabIndex={value === t.key ? 0 : -1} onClick={() => onChange(t.key)}
          style={{ background: "transparent", border: "none", borderBottom: `3px solid ${value === t.key ? "#2a78d6" : "transparent"}`, borderRadius: 0, padding: inline ? "2px 8px" : "4px 12px", fontWeight: value === t.key ? 700 : 400, color: value === t.key ? "#0b0b0b" : "#5f5d57" }}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Breadcrumb and status chips, in the top bar. */
export function Crumb({ info, chips, short }: { info?: PageInfo; /** Without the section. */ short?: boolean; chips: { text: string; tone: Badge["tone"] }[] }) {
  if (!info) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#6b6a65" }}>
      <span>{short ? "" : `${info.section} › `}<b style={{ color: "#222" }}>{info.label}</b></span>
      {chips.map((c) => <span key={c.text} style={{ fontSize: 11, borderRadius: 9, padding: "1px 8px", ...TONES[c.tone] }}>{c.text}</span>)}
    </div>
  );
}
