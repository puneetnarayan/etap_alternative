"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EMPTY_HV_DATA, HV_FIELDS, SLD_STYLES, isSldStyle, sanitizeHvData, type HvData, type SldSet, type SldStyle } from "@/core";
import { keep, kept } from "../keep";

const STYLE_KEY = "opd:sld-style:v1"; // localStorage: a preference of this browser
const HV_KEY = "opd:sld-hv:v1"; // project data, kept like the load list

export interface SldStyleState { style: SldStyle; setStyle: (s: SldStyle) => void; hv: HvData; setHv: (h: HvData) => void; /** Second style: the transformer shown alone, by set index (none = the whole set). */ sectionOf: (set: number) => number | undefined; setSection: (set: number, section: number | undefined) => void; /** False until the stored choice was read. */ ready: boolean }

/** The drawing style of the SLD and the HV values typed for the second style. A new `turn` reads them again. */
export function useSldStyle(turn = 0): SldStyleState {
  const [style, setStyleState] = useState<SldStyle>("iec");
  const [hv, setHvState] = useState<HvData>(EMPTY_HV_DATA);
  const [ready, setReady] = useState(false);
  const [sections, setSections] = useState<Record<number, number | undefined>>({});
  useEffect(() => {
    try {
      const s = localStorage.getItem(STYLE_KEY);
      if (isSldStyle(s)) setStyleState(s);
      setHvState(sanitizeHvData(JSON.parse(kept(HV_KEY) ?? "null")));
    } catch { /* storage blocked or damaged: start with the defaults */ }
    setReady(true);
  }, [turn]);
  return {
    style, hv, ready,
    sectionOf: (set) => (style === "ansi" ? sections[set] : undefined),
    setSection: (set, section) => setSections((o) => ({ ...o, [set]: section })),
    setStyle: (s) => { setStyleState(s); try { localStorage.setItem(STYLE_KEY, s); } catch { /* ignore */ } },
    setHv: (h) => { setHvState(h); keep(HV_KEY, JSON.stringify(h)); },
  };
}

/** Two buttons to choose the drawing style. */
export function StyleButtons({ st, column }: { st: SldStyleState; column?: boolean }) {
  return (
    <span role="group" aria-label="Drawing style" style={{ display: "inline-flex", gap: 4, flexDirection: column ? "column" : "row", flexWrap: "wrap" }}>
      {SLD_STYLES.map((s) => (
        <button key={s.key} type="button" title={s.title} aria-pressed={st.style === s.key} onClick={() => st.setStyle(s.key)}
          style={{ borderRadius: 14, fontWeight: st.style === s.key ? 700 : 400, background: st.style === s.key ? "#B5EAD7" : "#F3F3F1", borderColor: st.style === s.key ? "#7fc9ac" : "#d6d5cd", color: "#222" }}>
          {s.label}
        </button>
      ))}
    </span>
  );
}

/** Second style: show the whole set or one transformer of it, larger. */
export function SectionButtons({ st, set }: { st: SldStyleState; set: SldSet }) {
  if (st.style !== "ansi" || set.sections.length < 2) return null;
  const now = st.sectionOf(set.index);
  return (
    <span role="group" aria-label="Part of the set shown" style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      {[{ name: "Whole set" }, ...set.sections].map((s, i) => {
        const v = i === 0 ? undefined : i - 1;
        return <button key={s.name} type="button" aria-pressed={now === v} onClick={() => st.setSection(set.index, v)} style={{ borderRadius: 14, fontWeight: now === v ? 700 : 400, background: now === v ? "#D6E6F7" : "#F3F3F1", borderColor: "#d6d5cd", color: "#222" }}>{s.name}</button>;
      })}
    </span>
  );
}

/** Boxes for the values the project data does not hold (second style only). */
export function HvPanel({ st }: { st: SldStyleState }) {
  if (st.style !== "ansi") return null;
  const missing = HV_FIELDS.filter((f) => !st.hv[f.key].trim()).length;
  return (
    <details style={{ margin: "6px 0", border: "1px solid #E1E0D9", borderRadius: 8, padding: "4px 10px" }}>
      <summary style={{ cursor: "pointer" }}>HV side and bus values ({missing ? `${missing} to be provided` : "all given"})</summary>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 6, padding: "6px 0" }}>
        {HV_FIELDS.map((f) => (
          <label key={f.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            {f.label}
            <input value={st.hv[f.key]} maxLength={f.max} placeholder="TBP" onChange={(e) => st.setHv({ ...st.hv, [f.key]: e.target.value })} style={{ width: f.max > 10 ? 120 : 64, flexShrink: 0 }} />
          </label>
        ))}
      </div>
      <p style={{ fontSize: 12.5, margin: "2px 0 4px" }}>
        Text for the drawing only, the same for every transformer: nothing is calculated or checked from it, and it is not in the Excel files. Blank = TBP (to be provided). Tag, voltage ratio, vector group, impedance, make and remarks of each transformer are typed on the <Link href="/ecr">ECR page</Link>; an impedance typed there is used instead of the one here.{" "}
        {st.hv !== EMPTY_HV_DATA && missing < HV_FIELDS.length && <button type="button" onClick={() => st.setHv(EMPTY_HV_DATA)}>Clear all</button>}
      </p>
    </details>
  );
}
