import { otherSupplies, pathTo, type ConnLink, type ConnNode, type Connections } from "@/core";

const W = 148, H = 46, GAP = 30, ROW = 82, STEP = W + GAP, X0 = 12, Y0 = 26;
const FILL: Record<ConnNode["kind"], string> = { trafo: "#EBE3F8", board: "#DCEAFB", bus: "#DCEAFB", incomer: "#D6F2EC", imcc: "#D6F2EC", load: "#FFFBE6", off: "#FFE3E3", panel: "#EDEDEA" };
const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** The normal way to the chosen item in one line, and under it the other supplies, each up to the item that it reaches. */
export default function PathView({ c, id, onPick }: { c: Connections; id: string; onPick: (id: string) => void }) {
  const path = pathTo(c, id), main = [...path.map((l) => l.from), id], top = c.nodes.get(main[0])!, lead = top.gap ? 1 : 0;
  const others = otherSupplies(c, id), width = X0 * 2 + (main.length + lead) * STEP - GAP, height = Y0 + H + 12 + others.length * ROW;
  const box = (x: number, y: number, n: ConnNode, key: string) => (
    <g key={key} data-node={n.id} role="button" tabIndex={0} aria-label={`${n.name}, ${n.sub}`} onClick={() => onPick(n.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(n.id); } }} style={{ cursor: "pointer" }}>
      <title>{[n.name, n.sub, n.place, n.duty].filter(Boolean).join("\n")}</title>
      <rect x={x} y={y} width={W} height={H} rx={7} fill={FILL[n.kind]} stroke={n.id === id ? "#2A66B0" : "#7b8794"} strokeWidth={n.id === id ? 2.6 : 1.1} />
      <text x={x + W / 2} y={y + 19} textAnchor="middle" fontSize={12} fontWeight={700} fill="#222">{short(n.name, 21)}</text>
      <text x={x + W / 2} y={y + 35} textAnchor="middle" fontSize={10.5} fill="#555">{short(n.sub, 25)}</text>
    </g>
  );
  const arrow = (d: string, l: ConnLink, key: string) => <path key={key} d={d} fill="none" stroke={l.normal ? "#2e8b57" : "#C77700"} strokeWidth={l.normal ? 2.6 : 2} strokeDasharray={l.normal ? undefined : "6 4"} markerEnd={`url(#${l.normal ? "cn-a" : "cn-b"})`}><title>{l.by}</title></path>;
  const at = (i: number) => X0 + (i + lead) * STEP, gapBox = (x: number, y: number, key: string) => (
    <g key={key}><rect x={x} y={y} width={W} height={H} rx={7} fill="#fff" stroke="#C77700" strokeDasharray="5 4" /><text x={x + W / 2} y={y + 19} textAnchor="middle" fontSize={12} fontWeight={700} fill="#8a5200">Supply not known</text><text x={x + W / 2} y={y + 35} textAnchor="middle" fontSize={10.5} fill="#8a5200">see below</text></g>
  );
  return (
    <div style={{ overflowX: "auto", background: "#fff", border: "1px solid #ddd", borderRadius: 8 }}>
      <svg data-path viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`Supply of ${c.nodes.get(id)!.name}`} style={{ display: "block", width: "100%", minWidth: Math.round(width * 0.72), maxWidth: width, fontFamily: "inherit" }}>
        <defs>{[["cn-a", "#2e8b57"], ["cn-b", "#C77700"]].map(([k, f]) => <marker key={k} id={k} viewBox="0 0 8 8" refX={7} refY={4} markerWidth={9} markerHeight={9} markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z" fill={f} /></marker>)}</defs>
        <text x={X0} y={17} fontSize={11.5} fontWeight={700} fill="#2e8b57">Normal supply</text>
        {lead > 0 && gapBox(X0, Y0, "gap")}
        {path.map((l, i) => arrow(`M${at(i) + W} ${Y0 + H / 2}H${at(i + 1) - 1}`, l, `m${i}`))}
        {main.map((n, i) => box(at(i), Y0, c.nodes.get(n)!, n))}
        {others.map((o, k) => {
          const col = main.indexOf(o.to) + lead, y = Y0 + (k + 1) * ROW, mid = y + H / 2, chain = o.path.map((l) => l.from).slice(-Math.max(1, col)), first = col - chain.length, x = (i: number) => X0 + (Math.max(0, first) + i) * STEP;
          const nth = others.slice(0, k).filter((p) => p.to === o.to).length, tx = X0 + col * STEP + W / 2 + nth * 16;
          return (
            <g key={k} data-other>
              <text x={x(0)} y={y - 7} fontSize={11.5} fontWeight={700} fill="#A35F00">Other supply: close {o.link.off}</text>
              {chain.slice(1).map((n, i) => arrow(`M${x(i) + W} ${mid}H${x(i + 1) - 1}`, o.path[o.path.length - chain.length + i], `o${k}${n}`))}
              {arrow(`M${x(chain.length - 1) + W} ${mid}H${tx}V${Y0 + H + 2}`, o.link, `o${k}`)}
              {chain.map((n, i) => box(x(i), y, c.nodes.get(n)!, `${k}${n}`))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
