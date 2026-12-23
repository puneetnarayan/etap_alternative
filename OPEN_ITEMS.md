# Open engineering items

Not resolved by guessing. Accepted calculation conventions are unchanged unless explicitly authorised. Remind at each design milestone.

| # | Item | State |
|---|------|-------|
| 1 | Coordination of IMCC incomer ratings and PMCC outgoing feeder ratings. Both PMCC feeders carry the whole IMCC working current; the incomer ACB size is the user's choice (630 / 800 / 1000 / 1250 A). | Open |
| 2 | Applicable breaker-sizing standards and design margins (1.25 multiplier, ladder, 630 A / ACB threshold). | Open |
| 3 | Panel interpretation: one bus, all loads on it; Incomer 1 normal, Incomer 2 and the bus coupler (side by side at the other end) take over the whole IMCC when Incomer 1 is unhealthy; all three have the same rating. Loads are filled into IMCCs in list order. | Confirmed |
| 4 | Validation of the incomer sizing algorithm: IMCC design current = sum of working currents x 1.25; limit = ACB size x maximum loading (90 %, adjustable) on that design current (confirmed). The 1.25 multiplier and the electrical validation remain open. | Open |
| 5 | Duty/standby group validation (only a warning for a group with standby but no working load). | Open |
| 6 | Final Excel output format (one workbook: Summary, one sheet per IMCC, Notes). The PMCC workbook is the existing one; with the switch ON the list it is built from has the incomer rows added. | Open |
| 7 | The IMCC sample data: 16 of 51 rows have no W/S/Spare status (flagged, not counted); one row has "-" for amps and kW; the amps column is used as given (calculated at which voltage and power factor?). The ECR-9 / ECR-10 sheets were only an example. | Open |
| 8 | Meaning and applicability of the LCE calculation (working kVA x 0.8). Reported, not used. | Open |
| 9 | Electrical calculation and regression testing against an independent calculation. | Open |
| 10 | Standby (S) rows are not counted in the transformer sizing (PMCC or IMCC): confirmed, they would add transformers that are not needed. They are listed as excluded; the MCC and BOM tabs still select a breaker for them. PMCC parsing of `Spare` / `SP` is unchanged (not recognised there). | Confirmed |
| 11 | Carried over: BOM Class column logic; soft-starter rule (225 kW or 315 kW); which "yellow cells" need technical review. | Open |
| 12 | Soft starter (SS) is calculated like a DOL motor (pf 0.7, efficiency 0.93). | Confirmed |
| 13 | The incomer limit applies to design current (working x 1.25), at most the selected ACB x 90 % (adjustable). | Confirmed (90 % on design current) |
| 14 | Diversity factor is a multiplier on the loads of the list (default 1; 0.8 = 80 % of the sum). | Confirmed |
| 15 | Motor load factor applies to motors only, default 100 %. Standards review items still open: fault level against the switchgear rating, motor-starting voltage dip, VFD harmonics, incomer and busbar rating. | Open |
| 16 | 690 V uses the 4000 kVA transformer only; 2500 kVA asks for confirmation (raises the fault MVA, to be avoided). Fault level against the switchgear rating is not yet calculated (see 15). No limit of 20 transformers any more (ceiling 1000). | Confirmed; fault-level check open |
| 17 | SLD (one set per page, PDF): CT secondary 1 A (confirmed); standby feeders are distributed on a different section from the working duty partner and carry no load in the sizing (confirmed). The incomer ACB and bus coupler ACB rating rule is still to be provided by the user (shown as "to be provided", no CT until given). The standby ON check: a standby replaces its working duty partner and does not add to the load (confirmed); a standby with no partner adds its kVA. Which partner when a group has several working members: the closest in kVA (assumption). The 400 to 500 A band is now a 630 A EDO ACB everywhere (MCC, BOM, IMCC, SLD) on the user's instruction; the BOM template has no DOL sheet for a 630 A EDO ACB, so such a motor gets a BOM action instead of a sheet (to be decided). Fault-level and short-circuit data are not required for now. Transformer impedance, fault level and breaker short-circuit ratings are not in the app. | Open |
