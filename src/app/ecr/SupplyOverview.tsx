import type { Ecr, EcrSummary } from "@/core";

/** Which PMCC feeds which IMCC: Incomer 1 solid, Incomer 2 dashed, orange when both stand on the same bus. */
export default function SupplyOverview({ ecr, s }: { ecr: Ecr; s: EcrSummary }) {
  const W = Math.max(ecr.pmccs.length * 190, s.imccs.length * 112, 420), H = 150, short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const px = (i: number) => ((i + 0.5) * W) / ecr.pmccs.length, ix = (i: number) => ((i + 0.5) * W) / s.imccs.length;
  const pw = Math.min(200, W / ecr.pmccs.length - 16), iw = Math.min(110, W / s.imccs.length - 12);
  return (
    <div style={{ overflowX: "auto", background: "#fff", border: "1px solid #ddd", borderRadius: 8, padding: 4 }}>
      <svg data-overview viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Supply overview: which PMCC feeds which IMCC" style={{ display: "block", margin: "0 auto", fontFamily: "inherit" }}>
        {s.imccs.flatMap((i, n) => i.feeds.map((f, k) => {
          const p = ecr.pmccs.findIndex((x) => x.id === f.pmcc);
          if (p < 0 || !f.bus) return null;
          const x2 = ix(n) + (k ? 1 : -1) * iw * 0.22, x1 = px(p) + ((n + (k ? 0.7 : 0.3)) / s.imccs.length - 0.5) * pw * 0.85;
          return <path key={`${i.tag}${k}`} d={`M${x1} 40 C${x1} 75 ${x2} 70 ${x2} 104`} fill="none" stroke={i.sameBus ? "#E08A00" : k ? "#009688" : "#2A66B0"} strokeWidth={1.8} strokeDasharray={k ? "6 4" : undefined}><title>{`${i.tag} Incomer ${k + 1}: ${ecr.pmccs[p].tag}, bus ${f.bus}`}</title></path>;
        }))}
        {ecr.pmccs.map((p, n) => <g key={p.id}><rect x={px(n) - pw / 2} y={12} width={pw} height={28} rx={5} fill="#DCEAFB" stroke="#8FB4DE" /><text x={px(n)} y={31} textAnchor="middle" fontSize={13} fontWeight={700} fill="#222">{short(p.tag, 20)}</text></g>)}
        {s.imccs.map((i, n) => <g key={`${i.panel}${i.index}`}><rect x={ix(n) - iw / 2} y={104} width={iw} height={36} rx={5} fill="#D6F2EC" stroke={i.feeds.some((f) => f.missing) ? "#C62828" : "#6DBDB4"} /><text x={ix(n)} y={119} textAnchor="middle" fontSize={12} fontWeight={700} fill="#222">{i.tag}</text><text x={ix(n)} y={133} textAnchor="middle" fontSize={9.5} fill="#444">{i.feeds.map((f) => f.bus ?? "not fed").join(" / ")}</text></g>)}
      </svg>
      <small style={{ color: "#555" }}><b style={{ color: "#2A66B0" }}>━</b> Incomer 1 · <b style={{ color: "#009688" }}>╍</b> Incomer 2 · <b style={{ color: "#E08A00" }}>━</b> both on the same bus. Under each IMCC: the bus of Incomer 1 / Incomer 2. An overview, not an SLD.</small>
    </div>
  );
}
