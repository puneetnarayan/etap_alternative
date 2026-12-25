import PageHead from "../PageHead";
import DesignBasisPage from "./DesignBasisPage";

export const metadata = { title: "Design basis – Open Power Design" };

export default function Page() {
  return (
    <main>
      <PageHead title="Design basis (415 V)" note="Preliminary: not verified, not approved for construction.">
        The central values of the design. The SLD, the breaker and CT schedule, the motor and feeder schedule, the MCC Load List, the BOM and the IMCC design read them,
        so a change here changes all of them (the Transformer sizing keeps its own settings). Values are kept in this browser. Preliminary design: not verified, not approved for construction.
      </PageHead>
      <DesignBasisPage />
    </main>
  );
}
