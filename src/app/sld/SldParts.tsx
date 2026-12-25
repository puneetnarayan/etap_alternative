"use client";

import { REPORT_COLORS } from "@/core";
import type { MatrixTable } from "@/core/boq-matrix";

export const BORDER = `1px solid ${REPORT_COLORS.border}`;
export const th = { padding: "2px 6px", border: BORDER, background: REPORT_COLORS.header, color: "#000", fontWeight: "bold" as const, textAlign: "center" as const, whiteSpace: "nowrap" as const };
export const td = { padding: "2px 6px", border: BORDER, textAlign: "center" as const };
export const FEEDER_HEAD = ["Section", "Tag", "Feeder", "Type", "Starter", "kW", "Current (A)", "Design x1.25 (A)", "Device / release", "Poles", "Breaker", "CT (primary/1/1)", "Relay", "Starting current", "Duty group", "Note"];

/** Header groups of a matrix table: consecutive columns with the same group name share one header cell. */
function groupsOf(cols: { group: string }[]): { group: string; span: number }[] {
  const out: { group: string; span: number }[] = [];
  for (const c of cols) { const l = out[out.length - 1]; if (l && l.group === c.group) l.span += 1; else out.push({ group: c.group, span: 1 }); }
  return out;
}

/** The four BOQ matrix tables (quantity by rating, transformer set and bus section). */
export function BoqMatrixView({ tables }: { tables: MatrixTable[] }) {
  return (
    <>
      {tables.map((t) => (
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
    </>
  );
}

/** The feeder schedule table of one set. */
export function FeederTable({ sched, rows, onEdit }: { sched: string[][]; /** Load list row of each line. */ rows: (number | undefined)[]; onEdit: (row: number) => void }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", marginTop: 4 }}>
        <thead><tr><th style={th}><span style={{ fontWeight: 400 }}>Change</span></th>{FEEDER_HEAD.map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>{sched.map((r, i) => <tr key={i}><td style={td}>{rows[i] !== undefined && <button type="button" aria-label={`Change ${r[1] || r[2]}`} onClick={() => onEdit(rows[i]!)} style={{ padding: "0 8px" }}>Edit</button>}</td>{r.map((c, j) => <td key={j} style={{ ...td, textAlign: j === 1 || j === 6 || j === 9 ? "left" : "center" }}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
