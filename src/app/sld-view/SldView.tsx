"use client";

import { useEffect, useMemo, useState } from "react";
import type { ListKind } from "@/core";
import { useShell } from "../AppShell";
import { fromOtherTab, takeLatest } from "../keep";
import DrawingBox, { ZoomButtons, type Zoom } from "../sld/DrawingBox";
import { imccDrawings, pmccDrawings } from "../sld/drawings";
import { pngBlob, svgBlob } from "../sld/export";
import { useSldStyle } from "../sld/SldStyle";
import { useNotes, withNotes } from "../sld/useNotes";
import { useSldModel } from "../useSldModel";
import { rereadAt } from "../projects/store";

/** The drawing alone in its own browser tab (`/sld-view?list=pmcc|imcc&n=1`). It only reads: changes made in the other tab show here at once. */
export default function SldView() {
  const { reread } = useShell();
  const [want, setWant] = useState<{ kind: ListKind; n: number } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    takeLatest(); reread();
    setWant({ kind: q.get("list") === "imcc" ? "imcc" : "pmcc", n: Number(q.get("n")) || 1 });
    return fromOtherTab(() => { rereadAt(); reread(); setTurn((t) => t + 1); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return want && <View key={want.kind} {...want} turn={turn} />;
}

function View({ kind, n, turn }: { kind: ListKind; n: number; turn: number }) {
  const { loadList, assumptions, basis, imccDesign, imccList } = useShell();
  const pmcc = kind === "pmcc", list = pmcc ? loadList : imccList;
  const { model: plain, V, levels, setVoltage } = useSldModel({ loadList, assumptions, basis, enabled: pmcc, refreshKey: String(turn) });
  const { style, hv } = useSldStyle(turn), { notes, wait } = useNotes(kind), model = useMemo(() => withNotes(plain, notes), [plain, notes]);
  const all = useMemo(() => (pmcc ? pmccDrawings(model, { style, hv }) : imccDrawings(imccDesign, basis, notes)), [pmcc, model, style, hv, imccDesign, basis, notes]);
  const [index, setIndex] = useState(n);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [note, setNote] = useState("");
  const now = all.find((d) => d.key === index) ?? all[0];
  const drawing = useMemo(() => now?.draw(), [now]);
  useEffect(() => { document.title = `SLD ${now ? now.label : ""} – Open Power Design`; }, [now]);

  const save = async (what: "SVG" | "PNG" | "PDF") => {
    if (!drawing) return;
    if (wait) return setNote("The equipment data is still being read. Try again in a moment.");
    setNote("Preparing…");
    try {
      const blob = what === "SVG" ? svgBlob(drawing.svg) : what === "PNG" ? await pngBlob(drawing.svg, drawing.width, drawing.height)
        : pmcc ? await (await import("../sld/pdf")).buildSldPdf(model!, { fileName: list?.fileName ?? "", standbyOn: false, style, hv }) : await (await import("../sld/pdf")).buildImccPdf(imccDesign!, list?.fileName ?? "", basis, notes);
      const url = URL.createObjectURL(blob);
      Object.assign(document.createElement("a"), { href: url, download: `${what === "PDF" ? (pmcc ? "SLD" : "IMCC_SLD") : `SLD_${now.label.replace(/\s/g, "_")}`}.${what.toLowerCase()}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote("");
    } catch (e) { setNote(`Not saved: ${(e as Error).message}`); }
  };

  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column" }}>
      <div role="toolbar" aria-label="Drawing" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "3px 10px", borderBottom: "1px solid #CFE0F3", background: "#F3F8FE", fontSize: 13 }}>
        <b>{pmcc ? "SLD" : "IMCC SLD"}</b>
        <span role="group" aria-label={pmcc ? "Set" : "IMCC"} style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>{all.map((d) => <button key={d.key} type="button" aria-pressed={d === now} onClick={() => setIndex(d.key)} style={{ padding: "1px 9px", background: d === now ? "#B5EAD7" : "#fff" }}>{d.label}</button>)}</span>
        {pmcc && levels.length > 1 && levels.map((v) => <label key={v}><input type="radio" name="view-voltage" checked={v === V} onChange={() => setVoltage(v)} /> {v} V</label>)}
        <span>{now?.note}</span>
        <span style={{ flex: 1 }} />
        <span aria-live="polite">{note}</span>
        {drawing && <><ZoomButtons zoom={zoom} setZoom={setZoom} />{(["PDF", "SVG", "PNG"] as const).map((w) => <button key={w} type="button" title={w === "PDF" ? "All drawings, one A3 page each" : "This drawing"} onClick={() => void save(w)} style={{ padding: "1px 9px" }}>⬇ {w}</button>)}</>}
      </div>
      {drawing ? <DrawingBox drawing={drawing} zoom={zoom} setZoom={setZoom} style={{ flex: 1, minHeight: 0 }} /> : <p style={{ padding: 16 }}>There is nothing to draw yet: the {kind.toUpperCase()} load list has no complete working load.</p>}
    </div>
  );
}
