"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ACB_RATINGS_A, ACB_THRESHOLD_A, CT_PRIMARIES_A, DEFAULT_DESIGN_BASIS, DEFAULT_MCC_ASSUMPTIONS, MCCB_RATINGS_A, REPORT_COLORS, sanitizeDesignBasis,
  type DesignBasisSettings,
} from "@/core";
import { useShell } from "../AppShell";
import { Tabs, useTab } from "../chrome";

const BORDER = `1px solid ${REPORT_COLORS.border}`;
const th = { padding: "4px 8px", border: BORDER, background: REPORT_COLORS.header, color: "#000", fontWeight: "bold" as const, textAlign: "center" as const };
const td = { padding: "4px 8px", border: BORDER, textAlign: "center" as const };
const tdl = { ...td, textAlign: "left" as const };

/** A number input that applies a value only when it is a valid number inside the range (otherwise the previous value stays). */
function Num({ value, min, max, scale = 1, step, onChange, width = 80, label }: { value: number; min: number; max: number; scale?: number; step?: number; onChange: (v: number) => void; width?: number; label: string }) {
  const shown = (v: number) => String(Math.round(v * scale * 1e6) / 1e6);
  const [text, setText] = useState(shown(value));
  const ref = useRef<HTMLInputElement>(null);
  // Follow a value changed elsewhere (restored for this tab, reset), but never while the user is typing in this field.
  useEffect(() => { if (document.activeElement !== ref.current) setText(shown(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Number(text);
  const bad = text.trim() === "" || !Number.isFinite(n) || n / scale < min || n / scale > max;
  return (
    <input
      ref={ref} aria-label={label} inputMode="decimal" step={step} style={{ width, textAlign: "center", borderColor: bad ? "#b3261e" : undefined }} value={text}
      onChange={(e) => { setText(e.target.value); const x = Number(e.target.value); if (e.target.value.trim() !== "" && Number.isFinite(x) && x / scale >= min && x / scale <= max) onChange(x / scale); }}
      onBlur={() => setText(shown(value))}
    />
  );
}

/** An optional number (blank = not set). */
function OptNum({ value, onChange, label }: { value: number | undefined; onChange: (v: number | undefined) => void; label: string }) {
  const shown = value === undefined ? "" : String(value);
  const [text, setText] = useState(shown);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== ref.current) setText(shown); }, [shown]);
  const n = Number(text);
  const bad = text.trim() !== "" && !(Number.isFinite(n) && n >= 1 && n <= 10000);
  return (
    <input ref={ref} aria-label={label} inputMode="decimal" placeholder="no limit" style={{ width: 80, textAlign: "center", borderColor: bad ? "#b3261e" : undefined }} value={text}
      onChange={(e) => { setText(e.target.value); const t = e.target.value.trim(); if (t === "") onChange(undefined); else { const x = Number(t); if (Number.isFinite(x) && x >= 1 && x <= 10000) onChange(x); } }}
      onBlur={() => setText(shown)} />
  );
}

/** A short text input that follows a value changed elsewhere, but not while it is being typed in. */
function Txt({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== ref.current) setText(value); }, [value]);
  return <input ref={ref} aria-label={label} style={{ width: 80, textAlign: "center" }} value={text} maxLength={12} onChange={(e) => { setText(e.target.value); onChange(e.target.value); }} onBlur={() => setText(value)} />;
}

const Row = ({ label, children, note }: { label: string; children: ReactNode; note?: string }) => (
  <tr><td style={tdl}>{label}</td><td style={td}>{children}</td><td style={tdl}>{note ?? ""}</td></tr>
);
const Table = ({ title, children }: { title: string; children: ReactNode }) => (
  <section style={{ margin: "16px 0" }}>
    <h2 style={{ margin: "4px 0" }}>{title}</h2>
    <table style={{ borderCollapse: "collapse" }}>
      <thead><tr><th style={th}>Parameter</th><th style={th}>Value</th><th style={th}>Note</th></tr></thead>
      <tbody>{children}</tbody>
    </table>
  </section>
);

export default function DesignBasisPage() {
  const { view, assumptions: a, setAssumptions, basis: b, setBasis } = useShell();
  const [ctab, setCtab] = useTab("design-basis", ["system", "starters", "breakers", "ct", "incomer", "cables"] as const, "system"); // view C: tabs
  // View C shows one group at a time; the others are only hidden, so what is typed stays.
  const vis = (t: typeof ctab) => ({ display: view !== "c" || ctab === t ? "block" : "none" });
  const [resetKey, setResetKey] = useState(0);
  const set = (patch: Partial<DesignBasisSettings>) => setBasis(sanitizeDesignBasis({ ...b, ...patch }));
  const rule = Object.entries(b.incomerAcbByKva).map(([k, v]) => [Number(k), v] as const).sort((x, y) => x[0] - y[0]);
  const setRule = (rows: readonly (readonly [number, number])[]) => set({ incomerAcbByKva: Object.fromEntries(rows) });
  const [newKva, setNewKva] = useState("");
  const [newAcb, setNewAcb] = useState("");
  const addOk = Number(newKva) > 0 && Number(newAcb) > 0;

  return (
    <div key={resetKey}>
      <p>
        <button type="button" onClick={() => { setAssumptions(DEFAULT_MCC_ASSUMPTIONS); setBasis(DEFAULT_DESIGN_BASIS); setResetKey((k) => k + 1); }}>Reset all to the project defaults</button>
      </p>
      {view === "c" && (
        <Tabs
          tabs={[{ key: "system", label: "System and motors" }, { key: "starters", label: "Starters" }, { key: "breakers", label: "Breakers" }, { key: "ct", label: "CT, PROFINET, spare runs" }, { key: "incomer", label: "Incomer ACB" }, { key: "cables", label: "Cables (not used yet)" }]}
          value={ctab} onChange={setCtab}
        />
      )}

      <div style={vis("system")}>
      <Table title="System, motors and design current">
        <Row label="Design voltage for the 433 V level (V)" note="Currents of 433 V loads are calculated at this voltage (415 V design). The transformer label follows it. Other voltage levels use the voltage given.">
          <Num label="Design voltage" value={a.calcVoltage433} min={1} max={1000} onChange={(v) => setAssumptions({ ...a, calcVoltage433: v })} />
        </Row>
        <Row label="Frequency (Hz)" note="Fixed at 50 Hz (not used in any calculation yet)."><span>50</span></Row>
        <Row label="Motor efficiency (%)" note="DOL, star-delta and soft-starter motors given in kW (kW taken as motor output). Design basis 94 %: not manufacturer data.">
          <Num label="Motor efficiency" value={a.efficiency} scale={100} min={0.01} max={1} onChange={(v) => setAssumptions({ ...a, efficiency: v })} />
        </Row>
        <Row label="Motor power factor"><Num label="Motor pf" value={a.pfDol} min={0.01} max={1} onChange={(v) => setAssumptions({ ...a, pfDol: v })} /></Row>
        <Row label="VFD power factor" note="No efficiency is applied. VFD input current to be taken from the manufacturer's data."><Num label="VFD pf" value={a.pfVfd} min={0.01} max={1} onChange={(v) => setAssumptions({ ...a, pfVfd: v })} /></Row>
        <Row label="General feeder power factor" note="Feeders given in kW only, and the PMCC/IMCC block feeders in the schedules (assumed)."><Num label="Feeder pf" value={a.pfGeneral} min={0.01} max={1} onChange={(v) => setAssumptions({ ...a, pfGeneral: v })} /></Row>
        <Row label="Design current multiplier" note="Design current = current x multiplier (1.25, confirmed; not applied to the PMCC/IMCC block feeders)."><Num label="Design multiplier" value={a.designMultiplier} min={0.5} max={3} onChange={(v) => setAssumptions({ ...a, designMultiplier: v })} /></Row>
      </Table>
      </div>

      <div style={vis("starters")}>
      <Table title="Starters">
        <Row label="Starting current / full-load current, DOL"><Num label="Starting multiple DOL" value={b.startingMultiple.DOL} min={1} max={12} onChange={(v) => set({ startingMultiple: { ...b.startingMultiple, DOL: v } })} /></Row>
        <Row label="Starting current / full-load current, star-delta"><Num label="Starting multiple star-delta" value={b.startingMultiple["Star-delta"]} min={1} max={12} onChange={(v) => set({ startingMultiple: { ...b.startingMultiple, "Star-delta": v } })} /></Row>
        <Row label="Starting current / full-load current, soft starter" note="1.5 x is the user's choice: to be checked with the vendor."><Num label="Starting multiple soft starter" value={b.startingMultiple["Soft starter"]} min={1} max={12} onChange={(v) => set({ startingMultiple: { ...b.startingMultiple, "Soft starter": v } })} /></Row>
        <Row label="Soft starter above (kW)" note="A DOL motor above this size is taken as a soft-starter motor when the load list gives no starter method (SLD, BOM)."><Num label="Soft starter above kW" value={b.softStarterAboveKw} min={0.1} max={10000} onChange={(v) => set({ softStarterAboveKw: v })} /></Row>
      </Table>
      </div>

      <div style={vis("breakers")}>
      <Table title="Breakers and protection">
        <Row label="Thermal-magnetic MCCB for motors from (kW)" note="Below this a motor feeder has an MPCB."><Num label="Thermal-magnetic from kW" value={b.thermalMagneticMccbFromKw} min={0.1} max={10000} onChange={(v) => set({ thermalMagneticMccbFromKw: v })} /></Row>
        <Row label="Largest MPCB rating (A)" note="Blank = no limit. Project default 100 A. A motor below the limit above whose breaker is larger gets a thermal-magnetic MCCB, with a note.">
          <OptNum label="Largest MPCB rating" value={b.mpcbMaxA} onChange={(v) => set({ mpcbMaxA: v })} />
        </Row>
        <Row label="Poles, motor feeder (MPCB / MCCB)" note="A motor ACB is 4P (user), as the BOM sheets.">
          <select aria-label="Poles motor feeder" value={b.motorPoles} onChange={(e) => set({ motorPoles: Number(e.target.value) as 3 | 4 })}><option value={3}>3P</option><option value={4}>4P</option></select>
        </Row>
        <Row label="Poles, other outgoing feeder and every ACB">
          <select aria-label="Poles other feeder" value={b.feederPoles} onChange={(e) => set({ feederPoles: Number(e.target.value) as 3 | 4 })}><option value={3}>3P</option><option value={4}>4P</option></select>
        </Row>
        <Row label="630 A as MCCB (instead of EDO ACB)" note="Off: a design current of 400 to 630 A is a 630 A EDO ACB.">
          <input type="checkbox" aria-label="630 A as MCCB" checked={a.mccb630} onChange={(e) => setAssumptions({ ...a, mccb630: e.target.checked })} />
        </Row>
        <Row label="Largest MCCB (A)" note="Fixed: above it an EDO ACB. LSIG settings, Icu and Ics stay empty until fault data is available."><span>{ACB_THRESHOLD_A}</span></Row>
        <Row label="MCCB ratings (A)" note="Fixed list."><span>{MCCB_RATINGS_A.join(", ")}</span></Row>
        <Row label="EDO ACB ratings (A)" note="Fixed list; 800 A is built as 1000 A."><span>{ACB_RATINGS_A.join(", ")}</span></Row>
      </Table>
      </div>

      <div style={vis("ct")}>
      <Table title="Current transformers, PROFINET switches and spare runs">
        <Row label="CT metering secondary (A)"><Num label="CT metering secondary" value={b.ct.meteringSecondaryA} min={1} max={5} onChange={(v) => set({ ct: { ...b.ct, meteringSecondaryA: v } })} /></Row>
        <Row label="CT protection secondary (A)"><Num label="CT protection secondary" value={b.ct.protectionSecondaryA} min={1} max={5} onChange={(v) => set({ ct: { ...b.ct, protectionSecondaryA: v } })} /></Row>
        <Row label="CT metering class"><Txt label="CT metering class" value={b.ct.meteringClass} onChange={(v) => set({ ct: { ...b.ct, meteringClass: v } })} /></Row>
        <Row label="CT protection class"><Txt label="CT protection class" value={b.ct.protectionClass} onChange={(v) => set({ ct: { ...b.ct, protectionClass: v } })} /></Row>
        <Row label="CT primaries (A)" note="Fixed list. The smallest primary not below the breaker rating is used; below 100 A the primary is 'to be defined'."><span>{CT_PRIMARIES_A.join(", ")}</span></Row>
        <Row label="PROFINET switch: ports" note="One port per relay, filled fully, no uplink ports. Switches = (relays + spare ports) / ports, rounded up, counted per transformer set (PMCC) and per IMCC. The incomer and bus coupler ACBs and the MFMs are not on these switches: they have separate switches, see below."><Num label="Switch ports" value={b.profinetSwitch.ports} min={2} max={200} onChange={(v) => set({ profinetSwitch: { ...b.profinetSwitch, ports: Math.round(v) } })} /></Row>
        <Row label="PROFINET switch: spare ports (% of the relays)" note="Spare ports = this share of the relays of the set, rounded up."><Num label="Switch spare percent" value={b.profinetSwitch.sparePct} min={0} max={90} onChange={(v) => set({ profinetSwitch: { ...b.profinetSwitch, sparePct: v } })} /></Row>
        <Row label="ACB / MFM switch: ports" note="Separate Ethernet switches for the ACBs and the MFMs (one MFM per incomer and one per outgoing). Switches = (MFMs + incomer and bus coupler ACBs + spare ports) / ports, rounded up, per transformer set and per IMCC."><Num label="ACB / MFM switch ports" value={b.acbMfmSwitch.ports} min={2} max={200} onChange={(v) => set({ acbMfmSwitch: { ...b.acbMfmSwitch, ports: Math.round(v) } })} /></Row>
        <Row label="ACB / MFM switch: spare ports (%)" note="This share of the MFMs and ACBs, rounded up."><Num label="ACB / MFM switch spare percent" value={b.acbMfmSwitch.sparePct} min={0} max={90} onChange={(v) => set({ acbMfmSwitch: { ...b.acbMfmSwitch, sparePct: v } })} /></Row>
        <Row label="Spare cable runs per outgoing" note="Provision in the outgoing panel, no cable connected (shown on the SLD)."><Num label="Spare runs" value={b.spareRuns} min={0} max={5} onChange={(v) => set({ spareRuns: Math.round(v) })} /></Row>
      </Table>
      </div>

      <section style={{ margin: "16px 0", ...vis("incomer") }}>
        <h2 style={{ margin: "4px 0" }}>Incomer and bus coupler ACB by transformer rating</h2>
        <p style={{ margin: "2px 0 6px", fontSize: 13 }}>For the 433 / 415 V level. A rating not in the list (and any 690 V level) shows "to be provided".</p>
        <table style={{ borderCollapse: "collapse" }}>
          <thead><tr><th style={th}>Transformer (kVA)</th><th style={th}>Incomer and bus coupler ACB (A)</th><th style={th}></th></tr></thead>
          <tbody>
            {rule.map(([kva, acb]) => (
              <tr key={kva}>
                <td style={td}>{kva.toLocaleString("en-US")}</td>
                <td style={td}><Num label={`ACB for ${kva} kVA`} value={acb} min={1} max={10000} onChange={(v) => setRule(rule.map(([k, x]) => [k, k === kva ? v : x] as const))} /></td>
                <td style={td}><button type="button" onClick={() => setRule(rule.filter(([k]) => k !== kva))}>Remove</button></td>
              </tr>
            ))}
            <tr>
              <td style={td}><input aria-label="New transformer kVA" style={{ width: 80, textAlign: "center" }} value={newKva} onChange={(e) => setNewKva(e.target.value)} placeholder="kVA" /></td>
              <td style={td}><input aria-label="New ACB A" style={{ width: 80, textAlign: "center" }} value={newAcb} onChange={(e) => setNewAcb(e.target.value)} placeholder="A" /></td>
              <td style={td}><button type="button" disabled={!addOk} onClick={() => { setRule([...rule.filter(([k]) => k !== Number(newKva)), [Number(newKva), Number(newAcb)] as const]); setNewKva(""); setNewAcb(""); }}>Add</button></td>
            </tr>
          </tbody>
        </table>
      </section>

      <section style={{ margin: "16px 0", ...vis("cables") }}>
        <h2 style={{ margin: "4px 0" }}>Recorded in the design basis, not used yet (cable sizing is pending)</h2>
        <table style={{ borderCollapse: "collapse" }}>
          <thead><tr><th style={th}>Parameter</th><th style={th}>Value</th></tr></thead>
          <tbody>
            {[
              ["Conductor, insulation, voltage grade", "Aluminium, XLPE, 1.1 kV, armoured"], ["Installation, design ambient", "Cable ladder / tray, 45 °C"],
              ["Motor cable / non-motor feeder cable", "3-core / 3.5-core (neutral half a core)"], ["Maximum conductor size", "240 sq.mm"], ["Motor rating range", "0.37 kW to 315 kW"],
              ["Additional run", "One spare run over the calculated runs (installed, not loaded)"], ["Calculation precision", "Two decimals"],
              ["Ampacity, derating, voltage drop limits, lengths, short-circuit", "To be provided by the user"],
            ].map(([k, v]) => <tr key={k}><td style={tdl}>{k}</td><td style={tdl}>{v}</td></tr>)}
          </tbody>
        </table>
      </section>
    </div>
  );
}
