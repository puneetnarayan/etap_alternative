import PageHead from "../PageHead";
import Link from "next/link";
import SldPage from "./SldPage";

export const metadata = { title: "Single-line diagram – Open Power Design" };

export default function Page() {
  return (
    <main>
      <PageHead title="Single-line diagram">
        The output distribution of each set of transformers, one set per page: the incomer, bus couplers, feeder breakers (MCCB or ACB), CT ratios and feeder descriptions.
        It draws the combination of the <Link href="/transformers">Transformer sizing</Link> page (same settings). Rules and open items: <code>docs/sld.md</code>, <code>OPEN_ITEMS.md</code>.
      </PageHead>
      <SldPage />
    </main>
  );
}
