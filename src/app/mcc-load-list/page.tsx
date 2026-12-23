import MccLoadList from "./MccLoadList";

export const metadata = { title: "MCC Load List / Breaker Selection – Open Power Design" };

export default function Page() {
  return (
    <main>
      <h1>MCC Load List / Breaker Selection</h1>
      <p>
        Prepares an MCC load schedule with <b>preliminary</b> breaker selections as an Excel workbook (a Load list sheet with working
        formulas, and a Notes sheet with the assumptions). Currents come from the rated amps in the load list, or from kW with the
        assumptions on this page, which also gives the breaker ratings and rules.
        Selections need engineering approval.{" "}
        <a href="/PMCC_sample_load_list.xlsx" download>Download a sample PMCC load list (.xlsx)</a>.
      </p>
      <MccLoadList />
    </main>
  );
}
