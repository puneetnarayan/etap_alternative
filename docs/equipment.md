# Equipment data

The Equipment page (`/equipment`) shows every transformer, PMCC / IMCC and other panel of the open ECR. Grey values come from the design, blue ones from the layout
app; the yellow cells are typed. Typed values are stored as they are. **Nothing is calculated from them**, and short-time ratings are only a note from the nameplate.

- **Transformers:** the ones of the sizing, and those of the layout app that have no place in the design yet. Typing the tag of a layout transformer in the row of a bus
  gives it that place: its size shows there, and details typed before come along. The app does not guess the match.
- **PMCC / IMCC:** choose "Tag in layout app" to get the dimensions. Layout panels without a match are named below the table.
- **Other panels:** all panels of the layout app that are not PMCC, PCC or IMCC (33 kV, 6.6 kV, VFD ...).
- **Orange:** the nameplate kVA differs from the calculated rating, a tag is given twice, or the layout app does not have it.
- **Missing** counts the main fields only (`needed` in `src/core/equipment.ts`). **Checked** is a typed name with a date, not a proof; a later change to an item clears it.
- **Excel:** three sheets; change the yellow cells and bring the file back. Rows are found by the key in the last column. A cell made blank in Excel is cleared.
  Changed cells turn green, and one undo takes all of them back.
- An item that disappears from the design keeps its details, marked "not in the design".

Step 1 of the equipment data. To come, each after approval: feeder equipment (breakers, motors, VFDs, CTs, relays), library and own fields, more fields on the SLD and in the
ECR report. Cables wait for data.

In the code: `src/core/equipment.ts`, `src/core/equipment-data-workbook.ts`, `src/app/equipment/`. Stored in `Ecr.equip` (database: `power.ecr_design.equipment`); tag, ratio, vector
group, impedance, make and remarks of a transformer stay in `Ecr.trafos`, where the SLD and the ECR page read them.
