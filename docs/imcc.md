# IMCC design

Page: **IMCC Design** in the sidebar (`/imcc`, its own colour). Code: `src/core/imcc.ts` (design script, rules, feeders), `src/core/imcc-import.ts` (reads the IMCC list), `src/core/intake.ts` (PMCC / IMCC by file name), `src/core/imcc-workbook.ts` (Excel), `src/app/imcc/`. Tests: `src/core/__tests__/imcc.test.ts`.

## Inputs: two files, identified by name

Both inputs have the same layout (first sheet; header row with Description, W/S, Type (RDOL/DOL/VFD/SS/Feeder), Amps rating (A), kW rating (kW), Voltage level (V), optional Duty/standby group). Samples: `public/PMCC_sample_load_list.xlsx` and `public/IMCC_sample_load_list.xlsx` (linked from the pages).

- The **file name must start with PMCC or IMCC** (any case) so the data is identified: a PMCC file goes to the PMCC design (transformer sizing, MCC, BOM), an IMCC file to the IMCC design. Any other name is refused with a message.
- Either drop zone (sidebar, or the IMCC page) takes one or both files. If **both** are dropped together, a pop-up asks for confirmation; then each file is processed by its own logic. Two files of one kind at once are refused. Cancelling changes nothing.
- Entered amps are used in preference to kW (as everywhere in the app). W, w = working; S = standby; Spare = spare feeder (SP); a blank or other status is flagged and the row is not counted or placed; a number that cannot be read (e.g. "-") is flagged; a row at another voltage than the IMCC's (433 V) is not placed.

## Calculation on upload, download on tab click

When the files are added, **everything is calculated at once** (transformer sizing, MCC, BOM, IMCC) and shown; nothing is downloaded. **Clicking a tab in the sidebar** (Transformer sizing, MCC Load List / Breaker Selection, BOM, IMCC Design) opens it and downloads that tab's Excel. The **Input formats** tabs (PMCC input format, IMCC input format) show the expected columns, rules and the first rows of the sample file; the sample links stay in the sidebar and on the pages.

Calculated current: wherever a selection depends on a current, kW rows show the **current calculated from kW** beside the entered one and the one used (entered amps win): in the MCC results table and workbook, in the BOM table and its Index sheet (used, calculated from kW, design current) and in the IMCC panel and Excel (entered, calculated from kW, used). The PMCC type "SS" (soft starter) is read like DOL.

## Sidebar

Grouped tabs: **Input files** (drop zone showing the PMCC and IMCC file names, the **Use sample files** button and links to both samples), **General** (Home), **PMCC design** (Transformer sizing, MCC Load List / Breaker Selection, BOM; blue), **IMCC design** (IMCC Design and the Automatic PMCC feeders switch; teal) and **Analysis** (Load flow). **Use sample files** loads `PMCC_sample_load_list.xlsx` and `IMCC_sample_load_list.xlsx` (no pop-up: the click is the confirmation) and opens the Transformer sizing output; the IMCC tab shows the IMCC output. Field boxes, selects and buttons use pastel colours (`src/app/globals.css`).

## Stand-alone, with one switch

The IMCC design is separate from the other tabs and is linked to them only by the **Automatic PMCC feeders** switch in the sidebar (under the IMCC entry; ON by default; it blinks whether ON or OFF).

- **ON**: each IMCC incomer with a working load becomes an outgoing feeder row of the PMCC load list. Transformer sizing, MCC and BOM see the list with these rows added, so the transformer loading is recalculated and the number of transformers may change (the sizing page shows "+ N IMCC incomer feeders"). With the two sample files the sizing goes from 11 to 12 x 2000 kVA.
- **OFF**: the IMCC design is independent; the PMCC load list is exactly the uploaded file. This is not advisable: the PMCC loading then leaves out the IMCCs.

The switch state is kept in the browser (localStorage), the two lists in the browser tab (sessionStorage). The uploaded PMCC file is never modified: the rows are added on the fly (`appendFeedersToSheet`, a pure function of the uploaded sheet and the feeders, so there are no duplicates).

## Panel and operating philosophy

**Incomer 1 is at the beginning of the panel; Incomer 2 and the bus coupler are side by side at the other end.** One bus carries all the loads of the IMCC.

- **Normal**: Incomer 1 ON; Incomer 2 (alternate supply) ON without load up to the open bus coupler; bus coupler OFF. (Changed on the user's instruction; before, Incomer 2 was normally OFF.)
- **Incomer 1 unhealthy**: the bus coupler is switched ON. **Interlock**: if Incomer 1 is ON it is switched OFF first (`switchToFailover`: Incomer 1 OFF → bus coupler ON; `switchToNormal`: bus coupler OFF → Incomer 1 ON).
- Refused by `validateOperatingState`: Incomer 1 and the bus coupler ON together (interlock: the supplies must not run in parallel), and every state in which the IMCC bus has no supply. Changing the rule is an engineering change and needs a named authoriser.
- **ON is shown light green, OFF light red** (screen and Excel).

So Incomer 1, Incomer 2 and the bus coupler each carry the **whole IMCC** and have the **same rating**.

## Design script (`designImccs`)

1. Only **working (W / w)** loads are used for the design. `S` (standby) and `Spare` (shown as `SP`) are never counted. Any other status is flagged and the row is not counted or placed.
2. Current per load: the application's `currentFor` (pf DOL 0.85, VFD 0.9, feeder 0.7; DOL efficiency 0.94; 433 V loads at 415 V, from the shared design basis); entered amps beat kW. kVA = √3 x V x I / 1000. **SS = soft starter** (calculated like DOL, confirmed). The type **Feeder** replaces the old "PWR FDR" (an old "PWR FDR" is read as Feeder).
3. **The incomer ACB is chosen on the page: 630, 800, 1000 (default) or 1250 A, for all IMCCs, and separately for a single IMCC where needed** (`ownIncomerA`, by IMCC number; forgotten when another IMCC list is loaded). An IMCC is filled up to the limit of its own ACB; the loads after it move accordingly. All three devices (Incomer 1, Incomer 2, bus coupler) are this ACB.
4. **ACB maximum loading: 80 % by default, adjustable in a field (50 to 100 %).** One IMCC takes at most ACB size x maximum loading of design current (design = working current x 1.25), e.g. 1000 A x 80 % = 800 A.
5. Working loads are taken **in list order** and fill an IMCC; when the next load would exceed the limit, the next IMCC starts. The number of IMCCs follows from the loads. A single load above the limit is flagged and placed alone.
6. S and SP rows are placed with their group's IMCC, else with the preceding working load; they carry no working load.
7. Loading = design current / ACB rating, green within the limit, red above.
8. `LCE kVA` (working kVA x 0.8, reference workbook) is reported only (OPEN_ITEMS.md #8).

## Generated PMCC feeders (`imccFeederRows`)

Two rows per IMCC with a working load, one for each incomer: `IMCC-01 Incomer 1`, `IMCC-01 Incomer 2`, Type Feeder, Amps = the IMCC's working current, 433 V. **Incomer 1 = W, Incomer 2 = S** (only one carries the IMCC at a time; the transformer sizing counts only the working one: the standby feeder is listed but not counted), both with the IMCC tag as **group**, so the sizing places them on different transformer sections. Sized from the working current, not from the ACB rating.

**Check (`imccSupply`):** Incomer 2 of every IMCC has to be a PMCC outgoing (user). The IMCC page looks up both incomers in the finished PMCC design, shows bus and breaker, and warns with the reason when one is missing (switch OFF, no PMCC list, no working load ...) or when both are on the same bus.

## Output design (display and Excel)

Both show each IMCC in **panel order**: Incomer 1 (cyan) | the loads | Bus coupler (light yellow) above Incomer 2 (cyan). Colours are those of the other reports: light-orange headers, ON light green, OFF light red, W lavender, S pink, spare (SP) gold, DOL / SS, VFD and Feeder pastels, loading green when within and red when over the ACB maximum loading.

- **Loading block** at the top of each IMCC: Incomer 1, Incomer 2, bus coupler with the state in the normal case and when Incomer 1 is unhealthy (ON green / OFF red), working kVA and A, design A, the rating and the **loading % of the rating**.
- **Panel** below: Incomer 1 carries the totals, Incomer 2 and the bus coupler repeat them; the loads show method, W/S/SP, kW, current, kVA, working kVA / A, design A and breaker.
- **Excel** (`Download Excel (all IMCCs)`): Summary (IMCCs, ratings, loading %, checks, the generated PMCC feeders when the switch is ON), one sheet per IMCC (loading block, colour legend, bus layout, formulas for currents, kVA and totals, conditional red when over 100 %), and Notes (assumptions the formulas read). Spare rows are kept and shown as `SP`. The formulas were checked against a LibreOffice recalculation.
- On screen the loading rows can be collapsed; the operating-state buttons check a state against the rule.

## Running and testing

`npm run dev`, open **IMCC Design**, drop `IMCC_sample_load_list.xlsx` (and `PMCC_sample_load_list.xlsx`); toggle the sidebar switch and watch **Transformer sizing**. `npx vitest run`, `npx tsc --noEmit`, `npx next build`.

## Single-line diagram

`renderImccSvg` (`src/core/imcc-sld-svg.ts`) draws one IMCC: Incomer 1 | the feeders in list order (F01, F02 ...) | bus coupler | Incomer 2. Working, standby and
spare feeders are drawn; rows without a valid status or at another voltage belong to no IMCC and are not. It is shown below the IMCC load list and in its own
browser tab (`/sld-view?list=imcc&n=1`). There is no IMCC rule for cables yet.

## CTs, MPRs and Ethernet switches (`src/core/imcc-network.ts`)

Every motor feeder and every other feeder has a CT and an MPR, standby and spare ones too. Each MPR takes one port: relay switches per IMCC = (MPRs + spare ports) /
ports, rounded up, with the switch rule of the design basis (24 ports, 15 % spare; the same as for the PMCC). Incomers and bus coupler are not counted there: their
three ACBs and the multifunction meters (MFM: one per incomer and one per outgoing) have separate switches: (2 incomers + outgoings + 3 ACBs + 20 %) / 24 ports, rounded up. Shown on the SLD, the IMCC page and the Excel sheet "CT, MPR and switches".
