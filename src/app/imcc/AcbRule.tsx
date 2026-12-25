"use client";

import { useEffect, useState } from "react";
import { INCOMER_ACB_OPTIONS } from "@/core";
import { useShell } from "../AppShell";

/** Incomer ACB rating and its maximum loading: together they decide when the next IMCC starts. The same setting wherever it is shown. */
export default function AcbRule() {
  const { incomerAcbA, setIncomerAcbA, acbMaxLoading, setAcbMaxLoading } = useShell();
  const pct = String(Math.round(acbMaxLoading * 1000) / 10);
  const [text, setText] = useState(pct);
  useEffect(() => setText(pct), [pct]); // changed elsewhere or read from the browser
  const n = Number(text), good = text.trim() !== "" && n >= 50 && n <= 100;
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }} title="The IMCC is filled until its design current reaches this part of the ACB rating; the next load starts a new IMCC.">
      <label>Incomer ACB{" "}
        <select value={incomerAcbA} onChange={(e) => setIncomerAcbA(Number(e.target.value))}>{INCOMER_ACB_OPTIONS.map((r) => <option key={r} value={r}>{r} A</option>)}</select>
      </label>
      <label>max. loading{" "}
        <input inputMode="decimal" aria-invalid={!good} aria-label="ACB maximum loading (%)" value={text} style={{ width: 38, textAlign: "right", outline: good ? undefined : "2px solid #b3261e" }}
          onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() !== "" && v >= 50 && v <= 100) setAcbMaxLoading(v / 100); }} onBlur={() => setText(pct)} /> %
      </label>
      {!good && <span role="alert" style={{ color: "#b3261e" }}>50 to 100</span>}
    </span>
  );
}
