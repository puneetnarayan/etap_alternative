# Equipment data

The Equipment page (`/equipment`) shows every transformer, PMCC / IMCC and other panel of the open ECR. Grey values come from the design, blue ones from the layout
app; the yellow cells are typed. Typed values are stored as they are. **Nothing is calculated from them**, and short-time ratings are only a note from the nameplate.

- **Transformers:** the ones of the sizing, and those of the layout app that have no place in the design yet. Typing the tag of a layout transformer in the row of a bus
  gives it that place: its size shows there, and details typed before come along. The app does not guess the match.
- **PMCC / IMCC:** choose "Tag in layout app" to get the dimensions. Layout panels without a match are named below the table.
- **Other panels:** all panels of the layout app that are not PMCC, PCC or IMCC (33 kV, 6.6 kV, VFD ...).
- **Breakers, Motors, VFD / soft starters, CT / MPR:** one row per item of the load lists, with the results that the design already has. The breakers and CTs of the PMCC
  incomers and bus couplers, the outgoings to the IMCCs and the ACBs of the IMCCs are listed as well. Not listed: the fixed PMCC/IMCC feeders of the transformer sizing
  (an allowance without tags), loads that the design leaves out, and CTs of the IMCC incomers and couplers (the app has none).
- **Tags:** details of a load are kept by its tag, within its PMCC or IMCC list. A load without a tag, or with a tag used twice in the ECR, is orange and takes no details
  until the tag is put right in the load list. With another tag, or on another panel, a load starts without details; the old ones stay as "not in the design".
- **Feeder values that turn orange:** nameplate rating of a breaker, kW of a motor or CT primary that differs from the design; nameplate current of a motor above, or rated
  current of a VFD / soft starter below, the current that the design uses. A CT that is TBD in the design is not compared. Breaking capacity is only a note.
- **Orange:** the nameplate kVA differs from the calculated rating, a tag is given twice, or the layout app does not have it.
- **Missing** counts the main fields only (`needed` in `src/core/equipment.ts`). **Checked** is a typed name with a date, not a proof; a later change to an item clears it.
- **Excel:** seven sheets; change the yellow cells and bring the file back. Rows are found by the key in the last column. A cell made blank in Excel is cleared.
  Changed cells turn green, and one undo takes all of them back.
- An item that disappears from the design keeps its details, marked "not in the design".

## Library and own fields

The Library page (`/library`) holds the user's standard equipment, one list for all projects. It starts empty: the app brings no data of makers.

- **Fill it** by typing in the last line of a tab, from an Excel file ("Excel" gives one with empty lines), or with "Save to library…" on an item of the Equipment page.
- **Use it:** choose items on the Equipment page, then "Library…". Blank cells are filled; where a typed value differs, the app asks whether to keep or replace it.
  Tag, check note and remarks are never touched. The item keeps a link to the entry (`lib`), shown in its Library column; "(differs)" means that values are not the same any more.
- **A changed entry is never put into items by itself.** Its panel on the Library page lists the items with other values: now, library, and a tick. Ticked at the start are blank
  cells and values that the entry had before a change made on that page since it was opened; other values may have been changed on purpose. An updated item loses its check mark.
- **Removing an entry** leaves the values of the items as they are.
- **Own fields:** "+ Field…" adds a column to one kind of equipment, in all projects, in the library and in Excel. The column menu renames or removes it. Values of a removed
  field are kept but not shown; a field added with the same name brings them back.
- **Project files** carry the library along. Opening one adds the entries and fields that are missing here and changes none that are there.

## Fields on the SLD and in the ECR report

"SLD / Excel fields…" (SLD and ECR page; "Show…" on the Equipment page) opens one choice for all projects, made per type of switchboard. Nothing is chosen at the start: the
drawings and the report are then as before.

- **Types:** PMCC, IMCC, each panel type of the layout app, and transformers. The incomer and bus coupler cubicles belong to their switchboard: "6.6 kV Incomer" and
  "6.6 kV Bus Coupler" are parts of "6.6 kV Switchboard", with a "Part" column in Excel.
- **SLD** (PMCC and IMCC, both styles, PDF, SVG, PNG): data of a load under its feeder; data of the panel, its incomers and bus couplers above the drawing. Blank values are not
  drawn; a text of more than three lines under a feeder ends with "...". Loads without a tag, or with a tag used twice, have no data.
- **ECR report:** panel fields are more columns of the PMCC and IMCC sheets; feeder fields make the sheets "PMCC feeders" and "IMCC feeders"; every other type gets its own sheet
  with the sizes of the layout app. "–" means that the field does not apply. An ECR with layout panels only can have a report too.
- **Transformers:** tag, voltage ratio, vector group, impedance, make and remarks are always shown; other fields can be added to the report.

Steps 1 to 4 of the equipment data are done. Cables wait for data.

In the code: `src/core/equipment.ts`, `src/core/equipment-library.ts` (stored in `power.settings`, key `equipment-library`), `src/core/equipment-show.ts` (the choice, kept with the library), `src/app/library/`, `src/core/feeder-rows.ts`, `src/core/equipment-data-workbook.ts`, `src/app/equipment/`. Stored in `Ecr.equip` (database: `power.ecr_design.equipment`); tag, ratio, vector
group, impedance, make and remarks of a transformer stay in `Ecr.trafos`, where the SLD and the ECR page read them.
