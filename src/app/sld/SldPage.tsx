"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_OPTIONS, STANDARD_MCC_FEEDERS, REPORT_COLORS, boqMatrixTables, buildSld, equipmentLines, feederSchedule, fmtInt, fmtPct, parseLoadSheet, renderSetSvg, sizeTransformers,
  type SizingOptions, type SldModel,
} from "@/core";
import { useShell } from "../AppShell";
import { loadSizing } from "../sizingStore";
import { buildSldPdf } from "./pdf";

const BORDER = `1px solid ${REPORT_COLORS.border}`;
const th = { padding: "2px 6px", border: BORDER, background: REPORT_COLORS.header, color: "#000", fontWeight: "bold" as const, textAlign: "center" as const, whiteSpace: "nowrap" as const };
const td = { padding: "2px 6px", border: BORDER, textAlign: "center" as const };
const BAD = "#b3261e";
const FALLBACK: SizingOptions = { ...DEFAULT_OPTIONS, ratingsKva: [2000], mccFeeders: STANDARD_MCC_FEEDERS };
const HEAD = ["Section", "Tag", "Feeder", "Type", "Starter", "kW", "Current (A)", "Design x1.25 (A)", "Device / release", "Poles", "Breaker", "CT (primary/1/1)", "Relay", "Starting current", "Duty group", "Note"];

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Header groups of a matrix table: consecutive columns with the same group name share one header cell. */
function groupsOf(cols: { group: string }[]): { group: string; span: number }[] {
  const out: { group: string; span: number }[] = [];
  for (const c of cols) { const l = out[out.length - 1]; if (l && l.group === c.group) l.span += 1; else out.push({ group: c.group, span: 1 }); }
  return out;
}

export default function SldPage() {
  const { loadList, assumptions, basis } = useShell();
  const parsed = useMemo(() => (loadList ? parseLoadSheet(loadList.sheet) : null), [loadList]);
  const rows = parsed && parsed.errors.length === 0 ? parsed.rows : null;
  const [stored, setStored] = useState<{ opts: SizingOptions; voltages: number[] } | null>(null);
  const [voltage, setVoltage] = useState<number | null>(null);
  const [standbyOn, setStandbyOn] = useState(false);
  const [fit, setFit] = useState(true);
  const [showBoq, setShowBoq] = useState(false);
  const [pdf, setPdf] = useState<{ kind: "idle" | "busy" | "done" | "error"; text?: string }>({ kind: "idle" });
  useEffect(() => { setStored(loadSizing()); }, []);

  const opts = stored?.opts ?? FALLBACK;
  const levels = useMemo(() => {
    const present = [...new Set((rows ?? []).map((r) => r.voltageV).filter((v): v is number => v !== undefined))].sort((a, b) => a - b);
    const chosen = stored?.voltages?.filter((v) => present.includes(v)) ?? [];
    return chosen.length > 0 ? chosen : present.includes(433) || present.length === 0 ? [433] : [present[0]];
  }, [rows, stored]);
  const V = voltage !== null && levels.includes(voltage) ? voltage : levels[0];

  const model: SldModel | null = useMemo(() => {
    if (!rows) return null;
    // 690 V uses the 4000 kVA transformer only (the sizing page's own rule), whatever rating the page held.
    const result = sizeTransformers(rows, V, opts);
    return buildSld(result, rows, opts, { mcc: assumptions, basis });
  }, [rows, V, opts, assumptions, basis]);

  async function makePdf() {
    if (!model) return;
    setPdf({ kind: "busy" });
    try {
      const blob = await buildSldPdf(model, { fileName: loadList?.fileName ?? "", standbyOn });
      const base = (loadList?.fileName ?? "load_list").replace(/\.xlsx$/i, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "load_list";
      const name = `${base}_SLD_${V}V.pdf`;
      downloadBlob(blob, name);
      setPdf({ kind: "done", text: name });
    } catch (e) {
      setPdf({ kind: "error", text: `Could not create the PDF: ${(e as Error).message}` });
    }
  }

  async function makeSchedule(which: "breaker" | "load" | "equipment" = "breaker") {
    if (!model) return;
    setPdf({ kind: "busy" });
    try {
      const buf = which === "breaker"
        ? await (await import("@/core/breaker-ct-workbook")).breakerCtWorkbookBuffer(model, assumptions, { sourceName: loadList?.fileName })
        : which === "load"
          ? await (await import("@/core/load-schedule-workbook")).loadScheduleWorkbookBuffer(model, assumptions, { sourceName: loadList?.fileName })
          : await (await import("@/core/equipment-workbook")).equipmentWorkbookBuffer(model, assumptions, { sourceName: loadList?.fileName });
      const base = (loadList?.fileName ?? "load_list").replace(/\.xlsx$/i, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "load_list";
      const name = `${base}_${which === "breaker" ? "breaker_CT_schedule" : which === "load" ? "motor_feeder_schedule" : "panel_equipment_BOQ"}_${V}V.xlsx`;
      downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), name);
      setPdf({ kind: "done", text: name });
    } catch (e) {
      setPdf({ kind: "error", text: `Could not create the workbook: ${(e as Error).message}` });
    }
  }

  async function exportSet(index: number, kind: "svg" | "png") {
    if (!model) return;
    const set = model.sets.find((x) => x.index === index);
    if (!set) return;
    setPdf({ kind: "busy" });
    try {
      const { svg, width, height } = renderSetSvg(model, set, { standbyOn });
      const { pngBlob, svgBlob } = await import("./export");
      const base = (loadList?.fileName ?? "load_list").replace(/\.xlsx$/i, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "load_list";
      const name = `${base}_SLD_${V}V_set${index}.${kind}`;
      downloadBlob(kind === "svg" ? svgBlob(svg) : await pngBlob(svg, width, height), name);
      setPdf({ kind: "done", text: name });
    } catch (e) {
      setPdf({ kind: "error", text: `Could not create the ${kind.toUpperCase()}: ${(e as Error).message}` });
    }
  }

  const boqTables = useMemo(() => (showBoq && model ? boqMatrixTables(model, equipmentLines(model)) : null), [showBoq, model]);

  if (!loadList) return <p>No load list yet: add one at the top of the sidebar (.xlsx).</p>;
  if (!rows) return <p role="alert" style={{ color: BAD }}>{parsed?.errors.join(" ")}</p>;
  if (!model) return <p>No loads at {V} V, so there is nothing to draw.</p>;

  return (
    <div>
      <p>
        Load list: <b>{loadList.fileName}</b>.{" "}
        {stored ? "Same settings as the Transformer sizing page." : "The Transformer sizing page has not been opened in this tab, so the default settings are used (2000 kVA, 80 % / 90 % limits)."}
      </p>
      <p style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
        {levels.length > 1 && levels.map((v) => (
          <label key={v}><input type="radio" name="sld-voltage" checked={V === v} onChange={() => setVoltage(v)} /> {v} V</label>
        ))}
        <label title="Standby (S) feeders are always drawn but do not count in the sizing. ON: each standby replaces its working duty partner (the partner is off), and each section and set is re-checked.">
          <input type="checkbox" role="switch" checked={standbyOn} onChange={(e) => setStandbyOn(e.target.checked)} /> Standby feeders ON (replace their working partners; check only)
        </label>
        <label title="ON: each drawing is scaled to fit the width and the height of the preview. OFF: actual size, scroll sideways.">
          <input type="checkbox" role="switch" checked={fit} onChange={(e) => setFit(e.target.checked)} /> Fit drawing to the view
        </label>
        <label title="Show the BOQ matrix below the drawings: quantity by rating, transformer set and bus section (the same tables as the BOQ matrix sheet of the equipment workbook).">
          <input type="checkbox" checked={showBoq} onChange={(e) => setShowBoq(e.target.checked)} /> Show BOQ matrix
        </label>
        <button type="button" onClick={() => void makePdf()} disabled={pdf.kind === "busy"}>Download PDF (one A3 page per set)</button>
        <button type="button" onClick={() => void makeSchedule("breaker")} disabled={pdf.kind === "busy"}>Download breaker and CT schedule (Excel)</button>
        <button type="button" onClick={() => void makeSchedule("load")} disabled={pdf.kind === "busy"}>Download motor and feeder schedule with load summary (Excel)</button>
        <button type="button" onClick={() => void makeSchedule("equipment")} disabled={pdf.kind === "busy"}>Download panel schedule, equipment schedule and BOQ (Excel)</button>
      </p>
      <div aria-live="polite">
        {pdf.kind === "busy" && <p>Preparing the file…</p>}
        {pdf.kind === "done" && <p>✔ Downloaded: <b>{pdf.text}</b></p>}
        {pdf.kind === "error" && <p role="alert" style={{ color: BAD }}>{pdf.text}</p>}
      </div>
      <p style={{ fontSize: 13 }}>
        {model.transformers} x {fmtInt(model.ratingKva)} kVA = {model.layout.length} set{model.layout.length > 1 ? "s" : ""} of {[...new Set(model.layout)].join(" / ")}. Incomer and bus coupler ACB: {model.incomerAcbA ? <b>{fmtInt(model.incomerAcbA)} A (rule by transformer rating)</b> : <b>to be provided</b>} .
        Currents at {model.secondaryV} V (motors eta {assumptions.efficiency}, pf {assumptions.pfDol}). CT: primary/1/1 A, metering class 0.5, protection class 5P20. Feeder breakers follow the MCC rules (design current = current x {assumptions.designMultiplier}). {!model.fits && <b style={{ color: BAD }}>This combination does not fit within the limits (see the Transformer sizing page).</b>}
        {model.standbyCount > 0 ? ` ${model.standbyCount} standby feeder${model.standbyCount > 1 ? "s are" : " is"} drawn on a different section from the working duty partner; they carry no load in the sizing.` : ""}
      </p>
      {model.notes.length > 0 && <ul style={{ fontSize: 13 }}>{model.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}

      <style>{".sld-fit svg{display:block;width:100%;height:100%}"}</style>
      {model.sets.map((set) => {
        const { svg, width } = renderSetSvg(model, set, { standbyOn });
        const sched = feederSchedule(set);
        return (
          <section key={set.index} style={{ margin: "18px 0", border: BORDER, borderRadius: 8, padding: 8 }} aria-label={`SLD page ${set.index}`}>
            <h2 style={{ margin: "4px 0" }}>Page {set.index} of {model.sets.length}: set {set.index}</h2>
            <p style={{ margin: "2px 0 8px", fontSize: 13 }}>
              {set.size} transformers, load {fmtInt(set.kva)} kVA of {fmtInt(set.capacityKva)} kVA capacity ({fmtPct((set.kva / set.capacityKva) * 100)} %)
              {standbyOn && <> — with standby {fmtInt(set.kvaWithStandby)} kVA: <b style={{ color: set.withinLimitWithStandby ? "#1E7B34" : BAD }}>{set.withinLimitWithStandby ? "within the limits" : "OVER the limits"}</b></>}
            </p>
            <p style={{ margin: "0 0 6px", display: "flex", gap: 10 }}>
              <button type="button" onClick={() => void exportSet(set.index, "svg")}>Download SVG</button>
              <button type="button" onClick={() => void exportSet(set.index, "png")}>Download PNG (2x)</button>
            </p>
            {fit ? (
              // Scaled to the width and the height of the preview (the drawing keeps its proportions and is centred).
              <div className="sld-fit" style={{ background: "#fff", border: BORDER, height: "calc(100vh - 150px)", minHeight: 320 }} dangerouslySetInnerHTML={{ __html: svg }} />
            ) : (
              <div style={{ overflowX: "auto", background: "#fff", border: BORDER }}>
                <div style={{ minWidth: width }} dangerouslySetInnerHTML={{ __html: svg }} />
              </div>
            )}
            <details style={{ marginTop: 8 }}>
              <summary>Feeder schedule of this set ({sched.length} feeders)</summary>
              <div style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "collapse", marginTop: 4 }}>
                  <thead><tr>{HEAD.map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>{sched.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ ...td, textAlign: j === 1 || j === 6 || j === 9 ? "left" : "center" }}>{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </details>
          </section>
        );
      })}

      {showBoq && boqTables && (
        <section style={{ margin: "18px 0", border: BORDER, borderRadius: 8, padding: 8 }} aria-label="BOQ matrix">
          <h2 style={{ margin: "4px 0" }}>BOQ matrix</h2>
          <p style={{ margin: "2px 0 8px", fontSize: 13 }}>Quantity by rating (columns), transformer set and bus section (rows). Standby feeders are included. Blank = 0. The same tables are in the equipment workbook (sheet "BOQ matrix").</p>
          {boqTables.map((t) => (
            <div key={t.title} style={{ overflowX: "auto", margin: "12px 0" }}>
              <h3 style={{ margin: "4px 0", fontSize: 15 }}>{t.title}</h3>
              <table style={{ borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th} rowSpan={2}>Set</th><th style={th} rowSpan={2}>Bus section</th>
                    {groupsOf(t.cols).map((g, i) => <th key={i} style={th} colSpan={g.span}>{g.group}</th>)}
                    {t.withTotal && <th style={th} rowSpan={2}>Total</th>}
                  </tr>
                  <tr>{t.cols.map((c, i) => <th key={i} style={th}>{c.header}</th>)}</tr>
                </thead>
                <tbody>
                  {t.rows.map((r, ri) => {
                    const bg = r.kind === "set" ? "#FFF2CC" : r.kind === "all" ? "#FFE0B2" : "#E2EFDA";
                    const bold = r.kind !== "row";
                    return (
                      <tr key={ri} style={{ fontWeight: bold ? "bold" : undefined }}>
                        {r.kind === "row" ? <><td style={td}>{r.set}</td><td style={{ ...td, textAlign: "left" }}>{r.label}</td></> : <td style={{ ...td, background: bg, textAlign: "left" }} colSpan={2}>{r.label}</td>}
                        {r.cells.map((n, i) => <td key={i} style={{ ...td, background: bg }}>{n === 0 ? "" : n}</td>)}
                        {t.withTotal && <td style={{ ...td, background: bg, fontWeight: "bold" }}>{r.total === 0 ? "" : r.total}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
