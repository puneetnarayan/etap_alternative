# Single-line diagram (SLD) – rules as implemented

Code: `src/core/sld.ts` (model), `src/core/sld-svg.ts` (drawing), `src/app/sld/` (page and PDF). Tests: `src/core/__tests__/sld.test.ts`.

- **One set per page.** The page and the PDF (A3 landscape, one set per page, vector) draw the combination of the Transformer sizing page: the settings of that page are kept for the browser tab (`src/app/sizingStore.ts`); without them the defaults are used (2000 kVA, 80 % / 90 %).
- **Per set:** each transformer feeds its own bus section through a CT and an incomer ACB; bus couplers (normally open) join neighbouring sections; each feeder is a vertical bay: breaker, CT, relay, starter or VFD, cable leg, load symbol (M, F), tag, description, kW, amps and kVA. The fixed PMCC/IMCC feeders are drawn as one group per rating ("3 listed, 2 counted"). IEC 60617 symbols (to be confirmed by the user).
- **Design basis (`src/core/design-basis.ts`, 415 V module):** 415 V, 50 Hz; motors eta 0.94 and pf 0.85 (DOL, star-delta, soft starter), VFD pf 0.9 (no efficiency, as before), general feeder pf 0.7; design current = current x 1.25; the 433 V level is calculated at 415 V (the transformer label reads 6.6/0.415 kV). The same defaults feed the MCC Load List, the BOM and the IMCC design (one shared set of assumptions); the Transformer sizing stays at 433 V and eta 0.95.
- **Protection by application:** motor feeders (DOL, star-delta, soft starter): MPCB below 100 kW, thermal-magnetic MCCB from 100 kW (3P); above 400 A an ACB with electronic LSIG, 4P (user's decision, same as the BOM sheets). VFD input and every other feeder: MCCB with LSIG, 4P; ACB above 400 A (400 to 630 A a 630 A EDO ACB, then the next standard ACB; 3600 A added to the ladder). Every feeder has the same relay, a motor protection relay on PROFINET (all relays connect through the PROFINET switch to the PLC; the user's decision: there is no separate feeder relay). On motors its protection and current output are used; on VFD feeders and other feeders it only measures current and sends it to the PLC. LSIG settings, Icu and Ics are not populated (fault data pending).
- **Starter method:** optional load-list column "Starter method" (DOL, Star delta / Y-D, Soft starter / SS, VFD) and optional "Tag"; blank means DOL, and a DOL motor above 200 kW is a soft starter (as the BOM does). Starting current = full-load current x 6 (DOL), 2.5 (star-delta), 1.5 (soft starter: the user's choice, to be checked with the vendor). It is shown in the feeder schedule.
- **CT:** primary/1/1 A, metering class 0.5, protection class 5P20, primary = smallest standard primary not below the breaker rating (list 100 to 4000 A). Below 100 A the list has no primary: "to be defined". 3600 A is not in the CT list: the 4000 A primary is used.
- **Cables:** sizes are not calculated yet ("3C / 3.5C Al XLPE", size to be sized later). Each outgoing has one spare run provision (a dashed leg, no cable connected); loaded runs and installed runs will be shown separately once cable sizing exists. Neutral half a core, armoured (design basis, not yet used).
- **Incomer and bus coupler ACB:** by transformer rating (user): 2000 kVA 3200 A, 2500 kVA 3600 A; blank ("to be provided") for any other rating or 690 V. `SldOptions.incomerAcbA` / `couplerAcbA` override the rule (the CT follows). The transformer rated current is shown for reference.
- **Standby (S) feeders:** drawn dashed, not counted in the sizing. Each is placed on a different section from its working duty partner (the group column), in the partner's set; with no partner, on the least-loaded section. **"Standby feeders ON"** (check only; confirmed by the user: a standby replaces its working partner, it does not add to the load): each standby is paired with the working feeder of the same duty group closest to it in kVA (one-to-one). With the switch ON the partner is shown OFF, and each section and set is re-checked with section kVA + standby kVA - kVA of the partners switched off (normal limit per section, set capacity per set). The number of transformers is not changed. A standby with no partner (no group) adds its kVA.
- **Not covered:** transformer impedance, vector group, fault level, short-circuit ratings of the breakers. Very busy sections draw wider and shrink on the PDF page.

## Breaker and CT schedule (Excel)

Button on the SLD page; code `src/core/breaker-ct-workbook.ts`; test `src/core/__tests__/breaker-ct-workbook.test.ts`. One row per incomer, bus coupler and feeder (standby marked), set by set: current, design current, breaker type, rating, device, release, poles, CT primary and ratio (primary/1/1), CT classes, relay, starting current, status "Preliminary". Real formulas that read the **Assumptions** sheet (design voltage, efficiency, power factors, 1.25, thresholds, starting multiples, CT classes, incomer and coupler ACB, and the MCCB / ACB / CT ladders) - no project constant is typed into a formula. Blue = input, green = calculated, yellow = preliminary selection; orange headers; every cell centred and bordered; two decimals by number format (values are not rounded). Checked by recalculating the formulas in LibreOffice with the cached values removed: all 1925 cells of the PMCC sample matched the values of the application. Standby feeders are listed but the schedule does not depend on the standby switch.

## Motor and feeder schedule with load summary (Excel)

Second button on the SLD page; code `src/core/load-schedule-workbook.ts`; test `src/core/__tests__/load-schedule-workbook.test.ts`. Sheets: **Motor & feeder schedule** (one row per feeder: type, starter, duty, kW, entered current, quantity counted, demand factor, efficiency and pf used, current, design current, kVA, kW, kvar, demand kW / kvar, starting current, and the kVA of the Transformer sizing for reference), **Load summary** (per bus section and per set: feeders listed, connected kW, kvar, kVA, current, loading against the rating and the 80 % limit, demand kW / kvar / kVA, standby kVA not counted), **Assumptions**, **Notes**. kVA = sqrt(3) x V x I; kW = kVA x pf (so a motor's kW is the input kW, kW / efficiency); sections add kW and kvar, then kVA = sqrt(kW^2 + kvar^2). The demand factor is an input per feeder, default 1.00: no demand or diversity factor is assumed (the Transformer sizing keeps its own, which is why its kVA, on the 433 V and efficiency 0.95 basis, differs from the 415 V figures). PMCC/IMCC block feeders use the stated current, the quantity counted by the sizing and an assumed pf of 0.7. Same Excel conventions as the breaker and CT schedule. Checked by recalculating all formulas in LibreOffice with the cached values removed: all 1612 schedule cells and 192 summary cells of the PMCC sample matched.

## SVG and PNG export

Each set has "Download SVG" and "Download PNG (2x)" buttons (code `src/app/sld/export.ts`, helpers `svgFileText` and `pngScale` in `src/core/sld-svg.ts`). The SVG is the same self-contained drawing as on the page and in the PDF (standalone file with the XML declaration, literal colours, Helvetica). The PNG is the SVG drawn on a white canvas at 2x (scale reduced only if a side would pass 16000 pixels). Files are named `<load list>_SLD_<voltage>V_set<n>.svg / .png`; the standby switch setting is applied. Checked on the PMCC sample: the SVG is well-formed XML, the PNG is 2888 x 2632 for a 1444 x 1316 drawing.

## Design basis page

The sidebar item "Design basis" (`/design-basis`) shows and edits the central values: design voltage for the 433 V level, motor efficiency and power factor, VFD and general feeder power factor, design multiplier, starting multiples (DOL, star-delta, soft starter), soft-starter size, thermal-magnetic MCCB limit, poles, 630 A as MCCB, CT secondaries and classes, spare runs, and the incomer / bus coupler ACB by transformer rating (add, change, remove rows). The fixed lists (MCCB, ACB and CT ladders) and the cable items still to be provided are shown for reference only. Every value is checked (an invalid entry is marked red and the previous value stays); the values are kept for the browser tab (`sessionStorage`) and "Reset all" returns the project defaults. The SLD, the breaker and CT schedule, the motor and feeder schedule, the MCC Load List, the BOM and the IMCC design read them (core: `DesignBasisSettings`, `sanitizeDesignBasis` in `src/core/design-basis.ts`; the Transformer sizing keeps its own settings).

## Panel schedule, equipment schedule and BOQ workbook

Button "Download panel schedule, equipment schedule and BOQ (Excel)" (`src/core/equipment-workbook.ts`). Sheets: **Equipment schedule** (one line per item: transformer, incomer ACB, bus coupler ACB, outgoing breaker, CT, relay, starter, VFD, spare-run provision; set, bus section, tag, specification, rating, quantity, duty), **Panel schedule** (per bus section: outgoing breakers by type, CTs, relays, starters, VFDs, standby feeders, spare runs; per set: transformers, incomers, couplers), **BOQ** (SUMIFS over the equipment schedule, with the standby part shown), **Design assumptions** (values of the design basis when the file was made) and **Notes**. Counting rules: one breaker, one CT (primary/1/1, classes from the design basis) and one relay per outgoing feeder; one starter per non-VFD motor, one VFD per VFD feeder; standby feeders are real equipment and are included; PMCC/IMCC feeders are counted as listed with breaker type to be defined; no cable, gland or termination items (cable sizing pending); no spares or wastage added. Checked by recalculation in LibreOffice (2446 cells, 0 differences).

## MPCB maximum rating

Design basis setting "Largest MPCB rating (A)": project default 100 A (user's value); blank = no limit. When set, a motor below the thermal-magnetic kW limit whose selected breaker rating is larger gets a thermal-magnetic MCCB (3P, TM) instead of an MPCB, with a note on the feeder. The SLD legend, the breaker and CT schedule (formula, assumption "Largest MPCB rating", 0 = no limit) and the equipment workbook (assumptions sheet, BOQ) follow it. Checked by LibreOffice recalculation of the breaker and CT workbook with a 100 A limit (1120 cells, 0 differences; one sample motor, 90 kW on 200 A, changed from MPCB to MCCB).

With the default 100 A the PMCC sample changes: a 90 kW motor on a 200 A breaker is now a thermal-magnetic MCCB (was MPCB 200 A). A cleared value is kept as "no limit" for the browser tab.

## PROFINET switches in the BOQ

User's rule: 24-port switches filled fully, spare ports = 15 % of the relays rounded up (the user's example: 60 relays + 9 spare = 69 ports, so 24 + 24 + 12 relays on 3 switches), one port per motor protection relay, counted per transformer set. Switches of a set = ROUNDUP((relays + ROUNDUP(relays x 15 %)) / 24); no uplink ports (not required, user) and the count is per transformer set (user). Standby feeders have relays and are counted. Shown in the equipment schedule (one line per set, a formula reading the Design assumptions cells B5:B6 and the relay lines, so changing the ports or spare % in Excel recalculates), the panel schedule (per-set table) and the BOQ. Settings are on the Design basis page (`profinetSparePorts`, `profinetSwitches` in `src/core/design-basis.ts`). Sample: set 1 has 22 relays + 4 spare = 26 ports (2 switches), set 2 has 16 + 3 = 19 (1 switch). Not counted: PROFINET cabling, the PLC and switch accessories. This replaces the first version (20 % spare rounded down, 2 uplink ports, 17 usable ports).

The incomer and bus coupler ACBs and the multifunction meters (MFM) are not on these switches: they have separate switches ("ACB / MFM switch"). User's rule: one MFM per incomer and one per outgoing; switches = (MFMs + incomer and bus coupler ACBs + 20 %) / 24 ports, rounded up, per set.

Every feeder has a CT and an MPR, the fixed PMCC/IMCC feeders too (one per listed feeder). A CT below the list (breaker under 100 A) is counted with "primary to be defined".

## Preview fit

The SLD page has the switch "Fit drawing to the view" (ON by default): each set drawing is scaled to the width and the height of the preview area (proportions kept, centred). OFF shows the actual size with a sideways scroll. This changes only the preview; the PDF, SVG and PNG exports are unchanged.

## Symbols (IEC 60617)

The drawing uses IEC 60617 style symbols, as the user chose: circuit-breaker (MCCB, MPCB, ACB, incomer and bus coupler) as a switch with the cross on the contact; contactor (KM) as a switch with an arc on the blade; CT as a circle on the conductor (the conductor passes through it) with a dashed secondary leg to the relay; relay as a rectangle with the overcurrent measuring mark I> and the tag MPR; motor as a circle with M; transformer as two circles; busbar as a thick line. VFD, soft starter (SS) and star-delta (Y-D) stay labelled boxes. The symbols were drawn from knowledge of the standard (no copy of it was available): to be checked by the user against IEC 60617 or the company symbol library. The type of breaker (MPCB, MCCB, ACB) is shown by the text, no longer by colour fill.

## BOQ matrix sheet

Sheet "BOQ matrix" of the equipment workbook (layout approved by the user from a sample image): ratings in the column headers (grouped by breaker type), transformer sets and their bus sections down the rows with a set total and an all-sets total, the quantity at each intersection (SUMIFS over the equipment schedule; standby feeders included; blank = 0). Four tables: (1) outgoing feeder breakers by type and rating, including the PMCC/IMCC feeder breakers; (2) CTs by primary rating, with the incomer, bus coupler and outgoing-feeder CTs (bus coupler rows added); (3) transformers, incomer ACBs and bus coupler ACBs by rating; (4) relays, starters, VFDs and PROFINET switches (per set), without a total because the items differ. Checked by LibreOffice recalculation (2893 cells, 0 differences).

The SLD page has a checkbox "Show BOQ matrix" (off by default) that shows the same four tables below the drawings; the tables and the workbook sheet come from one function (`boqMatrixTables` in `src/core/boq-matrix.ts`), so the numbers are identical.

## Second style (HV side and relays)

The SLD page has two drawing styles (buttons "Drawing style", kept in the browser): style 1 as described above, and style 2 after a reference drawing given by the user (`src/core/sld-ansi-svg.ts`, dispatcher `drawSet`). Style 2 is vertical: HV bus, draw-out HV breaker, CTs with 50/51 and 50G, HV cable, isolator, transformer with 50/51, 51N and 87 tripping the lockout relay 86, LV CT, incomer ACB, LV bus, feeders. The symbols are ANSI/IEEE style, drawn from the reference picture and general knowledge (no copy of the standard was available): to be checked by the user.

- The LV side (sections, loads, breakers, CT ratios, relays, starters, standby check) comes from the same model as style 1. Style 1 is unchanged.
- The HV side is **not project data**. Twelve boxes on the page (HV bus, breaker, CTs, cable, isolator, impedance, LV bus ratings) take free text, the same for every transformer; blank is drawn as "TBP" (to be provided). Nothing is calculated or checked from them, and the Excel files and BOQ do not include HV equipment.
- The lockout relay 86 trips the HV breaker and the LV incomer ACB (user's decision; the reference drawing trips the HV breaker only). The relay functions (50/51, 50G, 51N, 87) and the delta / earthed-star connection are those of the reference drawing, confirmed by the user for the present stage. Relay settings are not covered.
- A set is wide, so one transformer can be shown alone, and the PDF has one A3 sheet per set followed by one sheet per transformer. File names end with `_style2`.

## Transformer details

Tag, voltage ratio, vector group, impedance, make and remarks typed on the ECR page are drawn at their transformer in both styles, also in the new tab and in the
PDF, SVG and PNG files. Text only: nothing is calculated from them. Blank details are left out (ratio: the level of the design as before; style 2: Z% from the HV box,
then "TBP"). Long text is shortened with "...": remarks to 5 lines in style 1, one line in style 2. Style 2 draws the delta / earthed-star symbol only when the vector
group is blank or D..yn.

## Changing the design on the SLD

Click a feeder (or **Edit** in the feeder schedule). A value is used on Enter or on leaving the field. The change is written into the load list
(`src/core/load-edit.ts`), which is the one source of the design, and everything is worked out again from it: no page keeps its own copy.

- Breaker, CT, bus and number of transformers are results of the design rules and cannot be typed. An edit can move feeders to another bus, because the
  loads are distributed again.
- PMCC/IMCC blocks are set on the Transformer sizing page; IMCC incomers come from the IMCC list. Neither can be changed on the SLD.
- Values that could not be calculated are refused with the reason. Undo keeps the last 100 changes until the page is reloaded.
- Storage (`src/app/keep.ts`): in this browser only, not on a server. Each tab works on its own copy; a new tab starts with the state saved last.
- "Download load list" gives an Excel file with the values only (not the formatting of the uploaded file) that can be uploaded again.
