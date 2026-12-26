# Connections

Page `/connections`, for the open ECR. It shows what is connected to what. **Nothing is calculated here**, also not whether another supply can carry a load.

- **Supplied by:** the normal way from the highest known source down to the item, with the breaker of each connection, and the other supplies with the switch that is open now.
- **Supplies:** everything below the item. Another supply that it could give is listed, not followed.
- **If switched off:** what loses its supply when the item is out of service, and what could supply it instead after closing one open switch. A bus that is itself out of
  service cannot supply its feeders, so they have no other connection; when only its transformer is out, the bus coupler can supply the bus.
- **Excel:** the three views of the chosen item, and all connections of the ECR.

## Where a connection comes from

| Connection | Source |
|---|---|
| Transformer - PMCC bus - feeder - load | load list and design |
| PMCC bus - IMCC Incomer 1 and 2 - IMCC bus | load lists, design, and the PMCC chosen on the ECR page |
| Bus couplers of a PMCC set and of an IMCC | design; normally open |
| Transformer - board | layout app ("feeds"), read only |
| 33 kV and 6.6 kV cubicles to transformers, VFD panels | not known yet: shown as missing. To be typed in step 2 |

A transformer of the layout app is joined to a PMCC bus when its tag is chosen on the ECR page. Until then the page says which tags are free.

Loads that are on no bus of the design are listed with the reason: another voltage than the transformers, or no W / S / Spare in the list. Loads without a tag are found by their
description. The fixed PMCC / IMCC feeders (63, 32, 16, 6 A) are an allowance without tags and are not listed.

## Code

`src/core/connections.ts` (network and tracing, pure functions), `connections-workbook.ts`, `src/app/connections/`. The network is made from the ECR summary each time; it is not stored.

Next steps, each after approval: 2 "Supplied from" table for the missing links, 3 list of points to check, 4 tracing on the drawings and in the SLD editor.
