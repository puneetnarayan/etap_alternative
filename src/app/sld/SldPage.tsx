"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  boqMatrixTables, drawSet, equipmentLines, feederSchedule, fmtInt, fmtPct,
} from "@/core";
import { useShell } from "../AppShell";
import { Tabs, useTab } from "../chrome";
import { useSldModel } from "../useSldModel";
import { buildSldPdf } from "./pdf";
import { BORDER, BoqMatrixView, FeederTable } from "./SldParts";
import { HvPanel, SectionButtons, StyleButtons, useSldStyle } from "./SldStyle";
import { useNotes, withNotes } from "./useNotes";
import ShowFieldsButton from "../equipment/ShowFields";
import SldWorkspace from "./SldWorkspace";
import FeederEdit, { pickedAt, type Picked } from "./FeederEdit";

const BAD = "#b3261e";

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

export default function SldPage() {
  const { loadList, assumptions, basis, view, exportRequest, clearExport, listEdit } = useShell();
  const { parsed, rows, stored, levels, V, setVoltage, model: plain } = useSldModel({ loadList, assumptions, basis });
  const { notes, wait, error: notesError } = useNotes("pmcc"), model = useMemo(() => withNotes(plain, notes), [plain, notes]);
  const st = useSldStyle();
  const { style, hv } = st;
  const suffix = style === "ansi" ? "_style2" : "";
  const [standbyOn, setStandbyOn] = useState(false);
  const [fit, setFit] = useState(true);
  const [picked, setPicked] = useState<Picked>(null);
  const [showBoq, setShowBoq] = useState(false);
  const [ctab, setCtab] = useTab("sld", ["drawings", "boq", "notes"] as const, "drawings"); // view C
  const [pdf, setPdf] = useState<{ kind: "idle" | "busy" | "done" | "error"; text?: string }>({ kind: "idle" });
  const tabbed = view === "c";
  const wantBoq = tabbed ? ctab === "boq" : showBoq;

  async function makePdf() {
    if (!model) return;
    setPdf({ kind: "busy" });
    try {
      const blob = await buildSldPdf(model, { fileName: loadList?.fileName ?? "", standbyOn, style, hv });
      const base = (loadList?.fileName ?? "load_list").replace(/\.xlsx$/i, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "load_list";
      const name = `${base}_SLD_${V}V${suffix}.pdf`;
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
      const section = st.sectionOf(index);
      const { svg, width, height } = drawSet(model, set, { standbyOn, style, hv, section });
      const { pngBlob, svgBlob } = await import("./export");
      const base = (loadList?.fileName ?? "load_list").replace(/\.xlsx$/i, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "load_list";
      const name = `${base}_SLD_${V}V_set${index}${section === undefined ? "" : `_${set.sections[section]?.name ?? ""}`}${suffix}.${kind}`;
      downloadBlob(kind === "svg" ? svgBlob(svg) : await pngBlob(svg, width, height), name);
      setPdf({ kind: "done", text: name });
    } catch (e) {
      setPdf({ kind: "error", text: `Could not create the ${kind.toUpperCase()}: ${(e as Error).message}` });
    }
  }

  const boqTables = useMemo(() => (wantBoq && model && view !== "b" ? boqMatrixTables(model, equipmentLines(model)) : null), [wantBoq, model, view]);

  // A download chosen in the Export menu of the top bar runs here (it needs this model); once, then the request is cleared.
  useEffect(() => {
    if (!exportRequest || !model || !st.ready || wait) return;
    const k = exportRequest;
    clearExport();
    if (k === "sld-pdf") void makePdf(); else void makeSchedule(k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportRequest, model, st.ready, wait]);

  if (!loadList) return <p>No load list yet: add one at the top of the sidebar (.xlsx).</p>;
  if (!rows) return <p role="alert" style={{ color: BAD }}>{parsed?.errors.join(" ")}</p>;
  const edit = <FeederEdit list={listEdit} model={model} V={V} picked={picked} setPicked={setPicked} />;
  if (!model) return <div>{edit}<p>No loads at {V} V, so there is nothing to draw.</p></div>;

  const info = (
    <>
      <p style={{ fontSize: 13 }}>
        {model.transformers} x {fmtInt(model.ratingKva)} kVA = {model.layout.length} set{model.layout.length > 1 ? "s" : ""} of {[...new Set(model.layout)].join(" / ")}. Incomer and bus coupler ACB: {model.incomerAcbA ? <b>{fmtInt(model.incomerAcbA)} A (rule by transformer rating)</b> : <b>to be provided</b>} .
        Currents at {model.secondaryV} V (motors eta {assumptions.efficiency}, pf {assumptions.pfDol}). CT: primary/1/1 A, metering class 0.5, protection class 5P20. Feeder breakers follow the MCC rules (design current = current x {assumptions.designMultiplier}). {!model.fits && <b style={{ color: BAD }}>This combination does not fit within the limits (see the Transformer sizing page).</b>}
        {model.standbyCount > 0 ? ` ${model.standbyCount} standby feeder${model.standbyCount > 1 ? "s are" : " is"} drawn on a different section from the working duty partner; they carry no load in the sizing.` : ""}{" "}
        Transformer tag, voltage ratio, vector group, impedance, make and remarks: type them on the <Link href="/ecr">ECR page</Link>.
      </p>
      {model.notes.length > 0 && <ul style={{ fontSize: 13 }}>{model.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    </>
  );

  if (view === "b") {
    return (
      <SldWorkspace
        st={st} model={model} levels={levels} V={V} setVoltage={setVoltage} standbyOn={standbyOn} setStandbyOn={setStandbyOn}
        busy={pdf.kind === "busy" || wait} status={pdf} onPdf={() => void makePdf()} onSchedule={(w) => void makeSchedule(w)} onSet={(i, k) => void exportSet(i, k)}
        notes={<>{info}</>} edit={edit} onPick={setPicked}
      />
    );
  }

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
        {!tabbed && <label title="ON: each drawing is scaled to fit the width and the height of the preview. OFF: actual size, scroll sideways.">
          <input type="checkbox" role="switch" checked={fit} onChange={(e) => setFit(e.target.checked)} /> Fit drawing to the view
        </label>}
        {!tabbed && <label title="Show the BOQ matrix below the drawings: quantity by rating, transformer set and bus section (the same tables as the BOQ matrix sheet of the equipment workbook).">
          <input type="checkbox" checked={showBoq} onChange={(e) => setShowBoq(e.target.checked)} /> Show BOQ matrix
        </label>}
        {!tabbed && <button type="button" onClick={() => void makePdf()} disabled={pdf.kind === "busy" || wait}>{style === "ansi" ? "Download PDF (A3: each set, then each transformer)" : "Download PDF (one A3 page per set)"}</button>}
        {!tabbed && <button type="button" onClick={() => void makeSchedule("breaker")} disabled={pdf.kind === "busy" || wait}>Download breaker and CT schedule (Excel)</button>}
        {!tabbed && <button type="button" onClick={() => void makeSchedule("load")} disabled={pdf.kind === "busy" || wait}>Download motor and feeder schedule with load summary (Excel)</button>}
        {!tabbed && <button type="button" onClick={() => void makeSchedule("equipment")} disabled={pdf.kind === "busy" || wait}>Download panel schedule, equipment schedule and BOQ (Excel)</button>}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}><span>Drawing style:</span><StyleButtons st={st} /><ShowFieldsButton type="pmcc" /></div>
      {notesError && <p role="alert" style={{ color: BAD, margin: "4px 0" }}>{notesError} The chosen equipment data is not on the drawing.</p>}
      <HvPanel st={st} />
      <div aria-live="polite">
        {pdf.kind === "busy" && <p>Preparing the file…</p>}
        {pdf.kind === "done" && <p>✔ Downloaded: <b>{pdf.text}</b></p>}
        {pdf.kind === "error" && <p role="alert" style={{ color: BAD }}>{pdf.text}</p>}
      </div>
      {tabbed && <Tabs tabs={[{ key: "drawings", label: `Drawings (${model.sets.length})` }, { key: "boq", label: "BOQ matrix" }, { key: "notes", label: "Notes and legend" }]} value={ctab} onChange={setCtab} />}
      {(!tabbed || ctab === "notes") && info}

      <style>{".sld-fit svg{display:block;width:100%;height:100%}"}</style>
      {(!tabbed || ctab === "drawings") && edit}
      {(!tabbed || ctab === "drawings") && model.sets.map((set) => {
        const { svg, width, height } = drawSet(model, set, { standbyOn, style, hv, section: st.sectionOf(set.index) });
        const sched = feederSchedule(set);
        return (
          <section key={set.index} style={{ margin: "18px 0", border: BORDER, borderRadius: 8, padding: 8 }} aria-label={`SLD page ${set.index}`}>
            <h2 style={{ margin: "4px 0" }}>Page {set.index} of {model.sets.length}: set {set.index}</h2>
            <p style={{ margin: "2px 0 8px", fontSize: 13 }}>
              {set.size} transformers, load {fmtInt(set.kva)} kVA of {fmtInt(set.capacityKva)} kVA capacity ({fmtPct((set.kva / set.capacityKva) * 100)} %)
              {standbyOn && <> — with standby {fmtInt(set.kvaWithStandby)} kVA: <b style={{ color: set.withinLimitWithStandby ? "#1E7B34" : BAD }}>{set.withinLimitWithStandby ? "within the limits" : "OVER the limits"}</b></>}
            </p>
            <p style={{ margin: "0 0 6px", display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button type="button" onClick={() => void exportSet(set.index, "svg")}>Download SVG</button>
              <button type="button" onClick={() => void exportSet(set.index, "png")}>Download PNG (2x)</button>
              <SectionButtons st={st} set={set} />
            </p>
            {fit ? (
              // Scaled to the width and the height of the preview (the drawing keeps its proportions and is centred).
              <div className="sld-fit sld-edit" onClick={(e) => { const x = pickedAt(e.target); if (x) setPicked(x); }} style={{ background: "#fff", border: BORDER, ...(style === "ansi" ? { aspectRatio: `${width} / ${height}`, width: "100%", boxSizing: "border-box", maxHeight: "max(320px, calc(100vh - 150px))" } : { height: "calc(100vh - 150px)", minHeight: 320 }) }} dangerouslySetInnerHTML={{ __html: svg }} />
            ) : (
              <div className="sld-edit" onClick={(e) => { const x = pickedAt(e.target); if (x) setPicked(x); }} style={{ overflowX: "auto", background: "#fff", border: BORDER }}>
                <div style={{ minWidth: width }} dangerouslySetInnerHTML={{ __html: svg }} />
              </div>
            )}
            <details style={{ marginTop: 8 }}>
              <summary>Feeder schedule of this set ({sched.length} feeders)</summary>
              <FeederTable sched={sched} rows={set.sections.flatMap((x) => x.feeders.map((f) => f.rowNumber))} onEdit={(row) => setPicked({ kind: "row", row })} />
            </details>
          </section>
        );
      })}

      {wantBoq && boqTables && (
        <section style={{ margin: "18px 0", border: BORDER, borderRadius: 8, padding: 8 }} aria-label="BOQ matrix">
          <h2 style={{ margin: "4px 0" }}>BOQ matrix</h2>
          <p style={{ margin: "2px 0 8px", fontSize: 13 }}>Quantity by rating (columns), transformer set and bus section (rows). Standby feeders are included. Blank = 0. The same tables are in the equipment workbook (sheet "BOQ matrix").</p>
          <BoqMatrixView tables={boqTables} />
        </section>
      )}
    </div>
  );
}
