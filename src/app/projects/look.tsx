import type { EcrSummary } from "@/core";

export const BLUE = { bg: "#DCEAFB", line: "#A9C8EC" }, TEAL = { bg: "#D6F2EC", line: "#8FD0C5" };
export const chip = (c: { bg: string; line: string }) => ({ display: "inline-block", background: c.bg, border: `1px solid ${c.line}`, borderRadius: 5, padding: "0 7px", fontSize: 12, color: "#222", maxWidth: 170, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const, verticalAlign: "bottom" });
const STATUS = { empty: ["#E8E7E2", "no load list"], over: ["#FFC7CE", "over the limit"], check: ["#FFE9B8", "to check"], ok: ["#C6EFCE", "calculated"] } as const;

export function Status({ s }: { s: EcrSummary | undefined }) {
  const [bg, text] = s ? STATUS[s.status] : ["#E8E7E2", "calculating…"];
  return <span title={s?.checks.join("\n")} style={{ background: bg, color: "#222", borderRadius: 9, padding: "1px 8px", fontSize: 11, whiteSpace: "nowrap", fontWeight: 400 }}>{s?.status === "check" ? `${s.checks.length} to check` : text}</span>;
}
/** A menu of actions that stays small: a list box that goes back to "⋯". */
export function More({ name, items }: { name: string; items: [string, () => void][] }) {
  return (
    <select aria-label={`More for ${name}`} title="Rename, copy, move, delete" value="" onClick={(e) => e.stopPropagation()} onChange={(e) => items[Number(e.target.value)]?.[1]()} style={{ width: 30, textAlign: "center", appearance: "none", cursor: "pointer", font: "inherit", background: "#fff", border: "1px solid #c9d6e4", borderRadius: 6 }}>
      <option value="" hidden>⋯</option>
      {items.map(([t], i) => <option key={t} value={i}>{t}</option>)}
    </select>
  );
}
