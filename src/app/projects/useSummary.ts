"use client";

import { useEffect, useState } from "react";
import { summarizeEcr, type Ecr, type EcrSummary } from "@/core";
import { useShell } from "../AppShell";

/** The results of ECRs, worked out one after the other so that the page stays usable. Kept until the data or the design basis changes. */
interface Kept { ecr: Ecr; a: unknown; b: unknown; result: EcrSummary }
const known = new Map<string, Kept>();
const hit = (e: Ecr, a: unknown, b: unknown) => { const k = known.get(e.id); return k && k.a === a && k.b === b && k.ecr.pmccs === e.pmccs && k.ecr.imccs === e.imccs && k.ecr.feeds === e.feeds && k.ecr.auto === e.auto && k.ecr.trafos === e.trafos ? k.result : undefined; };

/** The results of one ECR right now, from the kept ones when nothing changed. */
export function summaryNow(e: Ecr, a: Parameters<typeof summarizeEcr>[1], b: Parameters<typeof summarizeEcr>[2]): EcrSummary {
  const have = hit(e, a, b);
  if (have) return have;
  const result = summarizeEcr(e, a, b);
  known.set(e.id, { ecr: e, a, b, result });
  return result;
}

export function useSummaries(ecrs: readonly Ecr[]): (id: string) => EcrSummary | undefined {
  const { assumptions, basis } = useShell();
  const [, turn] = useState(0);
  useEffect(() => {
    const todo = ecrs.filter((e) => !hit(e, assumptions, basis));
    let t: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      const e = todo.shift();
      if (!e) return;
      known.set(e.id, { ecr: e, a: assumptions, b: basis, result: summarizeEcr(e, assumptions, basis) });
      turn((n) => n + 1);
      t = setTimeout(next, 0);
    };
    t = setTimeout(next, 0);
    return () => clearTimeout(t);
  }, [ecrs, assumptions, basis]);
  return (id) => { const e = ecrs.find((x) => x.id === id); return e && (hit(e, assumptions, basis) ?? known.get(id)?.result); }; // the last result stays in view until the new one is there
}
