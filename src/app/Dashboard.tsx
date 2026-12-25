"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { feederSchedule, fmtInt, fmtPct } from "@/core";
import LoadListZones from "./LoadListZones";
import { useShell } from "./AppShell";

const card = { background: "#fff", border: "1px solid #E1E0D9", borderRadius: 10, padding: 12, boxShadow: "0 1px 3px rgba(0,0,0,.06)" };
const pill = (tone: "warn" | "open" | "later") => ({
  display: "inline-block", minWidth: 50, textAlign: "center" as const, borderRadius: 9, padding: "1px 8px", fontSize: 11, marginRight: 8,
  background: tone === "warn" ? "#FFF1C9" : tone === "open" ? "#F9D6D6" : "#E8E7E2", color: tone === "warn" ? "#8a5a00" : tone === "open" ? "#a02020" : "#666",
});

/** Open items the project keeps (OPEN_ITEMS.md and the design notes). Not computed: they are the standing reminders. */
const OPEN_ITEMS: { tone: "warn" | "open" | "later"; text: string }[] = [
  { tone: "warn", text: "Soft-starter starting multiple 1.5× to be confirmed with the vendor" },
  { tone: "warn", text: "IEC 60617 breaker, CT and relay symbols to be checked against the standard" },
  { tone: "warn", text: "1.25 design multiplier: independent electrical check" },
  { tone: "warn", text: "IMCC sample: 16 blank-status rows and the amps-column basis (OPEN_ITEMS #7)" },
  { tone: "open", text: "Fault level, motor-starting voltage dip, VFD harmonics, incomer and busbar rating" },
  { tone: "later", text: "Cable sizing waits for your data (ampacity, derating, rules)" },
];

/** View A, B and C home: where the project stands, what to do next and the open items. `children` is the original home text. */
export default function Dashboard({ children }: { children: ReactNode }) {
  const { loadList, imccList, imccFeeders, sldModel: m } = useShell();
  const sets = m?.sets ?? [];
  const worst = sets.length ? Math.max(...sets.map((s) => (s.kva / s.capacityKva) * 100)) : undefined;
  const feeders = sets.reduce((n, s) => n + feederSchedule(s).length, 0);
  const steps: { href: string; label: string; done: boolean }[] = [
    { href: "/dashboard", label: "1 Inputs", done: !!loadList },
    { href: "/design-basis", label: "2 Design basis", done: false },
    { href: "/transformers", label: "3 Sizing", done: !!m },
    { href: "/mcc-load-list", label: "4 Selection", done: false },
    { href: "/sld", label: "5 Drawings", done: false },
    { href: "/bom", label: "6 BOQ and export", done: false },
  ];
  const current = steps.findIndex((s) => !s.done);
  const kpi = (label: string, value: string, note: string) => (
    <div style={card}><div style={{ fontSize: 12, color: "#52514e" }}>{label}</div><div style={{ fontSize: 24, fontWeight: 700 }}>{value}</div><div style={{ fontSize: 11, color: "#898781" }}>{note}</div></div>
  );
  const todo: { done: boolean; text: string; href?: string }[] = [
    { done: !!loadList, text: "Add the PMCC load list (and the IMCC list if you have one)" },
    { done: !!m, text: "Check the Transformer sizing", href: "/transformers" },
    { done: false, text: "Check the design basis values", href: "/design-basis" },
    { done: false, text: "Check the single-line diagram (one page per set)", href: "/sld" },
    { done: false, text: "Export the schedules and the BOQ (Export menu, top right)" },
  ];
  return (
    <div>
      <h1 style={{ margin: "2px 0 8px" }}>Project dashboard</h1>
      <div role="navigation" aria-label="Progress" style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "0 0 10px" }}>
        {steps.map((s, i) => (
          <Link key={s.href + s.label} href={s.href} style={{ textDecoration: "none", color: "#222", borderRadius: 16, padding: "5px 14px", background: s.done ? "#D5EFDD" : "#E8E7E2", fontWeight: i === current ? 700 : 400, outline: i === current ? "2px solid #4A86C5" : "none" }}>
            {s.label}{s.done ? " ✓" : ""}
          </Link>
        ))}
      </div>
      <LoadListZones />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginBottom: 10 }}>
        {kpi("Transformer sets", m ? String(sets.length) : "—", m ? `${m.transformers} × ${fmtInt(m.ratingKva)} kVA` : "add a load list")}
        {kpi("Worst set loading", worst !== undefined ? `${fmtPct(worst)} %` : "—", "load of the set / its capacity")}
        {kpi("Incomer ACB", m?.incomerAcbA ? `${fmtInt(m.incomerAcbA)} A` : "—", "rule by transformer kVA")}
        {kpi("Feeders drawn", m ? String(feeders) : "—", m ? `${m.standbyCount} standby` : "from your load list")}
        {kpi("IMCC incomers", imccList ? String(imccFeeders.length) : "—", imccList ? "added as PMCC feeders (switch permitting)" : "no IMCC list")}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <div style={{ ...card, flex: "1.3 1 340px" }}>
          <b>Next steps</b>
          {todo.map((t) => (
            <div key={t.text} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderBottom: "1px solid #eee" }}>
              <span aria-hidden>{t.done ? "☑" : "☐"}</span><span>{t.text}</span>
              {t.href && <Link href={t.href} style={{ marginLeft: "auto" }}>Open ›</Link>}
            </div>
          ))}
        </div>
        <div style={{ ...card, flex: "1 1 340px" }}>
          <b>Open items</b>
          {OPEN_ITEMS.map((o) => <div key={o.text} style={{ padding: "5px 0", borderBottom: "1px solid #eee" }}><span style={pill(o.tone)}>{o.tone === "warn" ? "review" : o.tone}</span>{o.text}</div>)}
          <div style={{ fontSize: 11, color: "#898781", marginTop: 6 }}>Everything on these pages is preliminary until an engineer has checked it.</div>
        </div>
      </div>
      <details style={{ marginTop: 14 }}><summary style={{ cursor: "pointer" }}><b>Method, design basis and standards</b></summary>{children}</details>
    </div>
  );
}
