"use client";

import { useEffect, useState } from "react";
import { INCOMER_ACB_OPTIONS, fmtInt } from "@/core";
import { useShell } from "../AppShell";

const row = { display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" } as const;

/** The rating used for every IMCC without its own one, and the maximum loading of all. Together they decide when the next IMCC starts. */
export default function AcbRule() {
  const { incomerAcbA, setIncomerAcbA } = useShell();
  return (
    <span style={row}>
      <label>Default incomer ACB{" "}
        <select value={incomerAcbA} onChange={(e) => setIncomerAcbA(Number(e.target.value))}>{INCOMER_ACB_OPTIONS.map((r) => <option key={r} value={r}>{fmtInt(r)} A</option>)}</select>
      </label>
      <MaxLoading />
    </span>
  );
}

/** The rating of one IMCC (1 = the first of this list): its own, or the default. */
export function OwnAcb({ imcc }: { imcc: number }) {
  const { incomerAcbA, ownAcbA, setOwnAcbA, setIncomerAcbA, imccDesign } = useShell();
  const own = ownAcbA[imcc], tag = imccDesign?.imccs.find((i) => i.index === imcc)?.tag ?? `IMCC-${String(imcc).padStart(2, "0")}`;
  return (
    <span style={{ ...row, fontWeight: 400 }} title={`Changes ${tag} only (both incomers and the bus coupler). Loads that no longer fit go to the next IMCC.`}>
      <label>{tag} incomer ACB{" "}
        <select value={own ?? ""} onChange={(e) => setOwnAcbA(imcc, Number(e.target.value) || undefined)} style={{ fontWeight: own ? 700 : 400 }}>
          <option value="">Default ({fmtInt(incomerAcbA)} A)</option>
          {INCOMER_ACB_OPTIONS.map((r) => <option key={r} value={r}>{fmtInt(r)} A</option>)}
        </select>
      </label>
      {own !== undefined && <button type="button" title={`Makes ${fmtInt(own)} A the default and removes the ratings of single IMCCs`} onClick={() => setIncomerAcbA(own, true)}>Use for all</button>}
    </span>
  );
}

export function MaxLoading() {
  const { acbMaxLoading, setAcbMaxLoading } = useShell();
  const pct = String(Math.round(acbMaxLoading * 1000) / 10);
  const [text, setText] = useState(pct);
  useEffect(() => setText(pct), [pct]); // changed elsewhere or read from the browser
  const n = Number(text), good = text.trim() !== "" && n >= 50 && n <= 100;
  return (
    <span style={row} title="All IMCCs: each is filled until its design current reaches this part of its ACB rating; the next load starts a new IMCC.">
      <label>max. loading{" "}
        <input inputMode="decimal" aria-invalid={!good} aria-label="ACB maximum loading (%)" value={text} style={{ width: 38, textAlign: "right", outline: good ? undefined : "2px solid #b3261e" }}
          onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() !== "" && v >= 50 && v <= 100) setAcbMaxLoading(v / 100); }} onBlur={() => setText(pct)} /> %
      </label>
      {!good && <span role="alert" style={{ color: "#b3261e" }}>50 to 100</span>}
    </span>
  );
}
