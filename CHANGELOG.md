# Changelog

## Unreleased

- **Login:** an eye in the password box shows the password while it is kept pressed; spaces before or after it are ignored. "Reset password" sends a link to the
  address in the server settings; it works once, for 30 minutes (`docs/database.md`).
- **Frosted glass finish** on all screens and in all views: header, sidebar, cards, menus and windows. Tables, sheets and drawings stay solid white for easy reading.
  It turns solid with the "reduce transparency" setting of the computer. Appearance only: no calculation, data or export changes.
- **Equipment page** (`/equipment`, `docs/equipment.md`): nameplate data, make, datasheet and check note for transformers, PMCCs, IMCCs and the other panels of the layout
  app, with its dimensions. Set one value for many, show only what is missing, Excel out and back. Nothing is calculated from it.
- **Equipment page, step 2:** tabs for breakers, motors, VFDs / soft starters and CTs / MPRs from the load lists. Details are kept by the tag of the load. Nameplate values
  that do not fit the design are marked. The IMCC load list has a Tag column too (it changes no result). Tables can keep their first columns in view.
- **Library and own fields** (`/library`): standard equipment that the user enters once and puts into many items, from the table or an Excel file; it starts empty. A changed entry
  is offered to the items that use it, never applied by itself. Columns of your own on the Equipment page, the Library and in Excel.
- **Equipment data on the SLD and in the ECR report:** choose the fields for each type of switchboard (PMCC, IMCC, 33 kV, 6.6 kV, VFD ...). PMCC and IMCC fields can go on
  their SLDs; all types can go in the Excel report, each with its own table. Incomer and bus coupler cubicles count as part of their switchboard. Nothing is chosen at the start.
- **Connections page** (Phase 3, step 1): choose any transformer, bus, IMCC, load or layout panel and see what supplies it, its other supplies, what it supplies, and what
  loses its supply when it is switched off, with an Excel report. Connections that nobody has given are shown as missing, never guessed.
- **Drawings with few feeders:** the load text of an IMCC no longer runs into the bus coupler text, and the notes below IMCC and PMCC drawings are no longer cut off.
- The server runs in Singapore (`vercel.json`), next to the database.
- **Projects in the Neon database, with a shared password** (`docs/database.md`). Projects and ECRs are shared with the layout app; load lists, settings, IMCC feeds,
  transformer details and the design basis have tables of their own. Every change is saved by itself; other computers see it. Projects that are only in the browser
  are copied after a click on "Copy to the database". The transformers of the layout app are offered as tags on the ECR page. Without a database the app works as before.
- **Transformer details on the SLD:** tag, voltage ratio, vector group, impedance, make and remarks from the ECR page, in both styles and in the PDF, SVG and PNG.
- **Projects / departments, ECRs, PMCCs, IMCCs and transformers** (`docs/projects.md`). The app opens on the Projects page. A project holds ECRs; an ECR holds
  any number of PMCCs and IMCC lists, and its transformers. The ECR page shows which PMCC feeds each IMCC incomer (Incomer 1 and 2 can come from different
  PMCCs), the loading, and a transformer table for tag, voltage ratio, vector group, impedance, make and remarks. Rename, copy, move, delete; Excel overview.
  Projects stay in this browser; save a project file to keep a backup or to open it on another computer. **Lists already in the browser move into "My project"**.
- The sample files are a separate practice project, not counted in the projects. The former Home page is now "Dashboard" (`/dashboard`).
- **Transformer sizing settings are kept per PMCC.** Before, opening the Transformer sizing page set them back to the defaults.
- **Excel back into the table:** drop an edited Excel file on the PMCC or IMCC load list. The table takes it over and marks changed cells, their columns and
  rows, and new rows; pointing at a cell shows the value before. One undo brings the old list back.
- **IMCC single-line diagram:** one drawing per IMCC with every placed feeder, Incomer 1 at the left, bus coupler and Incomer 2 at the right end. PDF, SVG, PNG.
- **Drawings below the table** are fitted to the space, for PMCC and IMCC, and open in their own browser tab, which follows changes to the list.
- **IMCC rules changed (user):** Incomer 2 is normally ON (without load, bus coupler OFF). An IMCC is filled to 80 % of the incomer ACB rating (was 90 %,
  adjustable); more load goes to the next IMCC. **Existing lists can give more IMCCs than before.** Rating and limit can also be set beside the IMCC drawing.
- **Incomer ACB rating per IMCC:** each IMCC can have its own rating (beside its drawing or its name on the IMCC page); the others keep the default.
- **IMCC CTs, MPRs and Ethernet switches:** every feeder has a CT and an MPR on the SLD; relay switches are counted per IMCC, with a separate switch for the
  incomer and coupler ACBs and the MFMs. New Excel sheet "CT, MPR and switches".
- **PMCC: separate Ethernet switch** for the incomer and bus coupler ACBs and the MFMs, one per transformer set, in the equipment schedule, BOQ and BOQ matrix.
- **CT and MPR on the fixed PMCC/IMCC feeders** (63, 32, 16, 6 A) as well: on both SLD styles, in the schedules, the BOQ and the switch count. CTs without a
  known primary (breaker below 100 A) are now counted too, as "primary to be defined"; IMCC feeders below 100 A show TBD, not a 100 A CT.
- **MFMs:** one per incomer and one per outgoing, in the PMCC schedules and BOQ and the IMCC Excel sheet. ACB / MFM switches = (MFMs + ACBs + 20 %) / 24
  ports, rounded up, per transformer set and per IMCC; ports and spare share are on the Design basis page.
- **IMCC incomers in the PMCC are checked:** the IMCC page shows the PMCC bus and breaker of both incomers of every IMCC, and warns when one is missing or when
  both are on the same bus.
- **Separate boxes for the PMCC and IMCC load list** on the Home and Load list pages, with the column headers in colour: required, optional, found, missing. The
  box decides which list it is, so any file name works. A PMCC file that cannot be read no longer replaces the list in use.
- Table rows are lower (21 px instead of 29 px).
- **More room for the work:** ☰ in the top bar shows the sidebar when you point at it, and 📌 pins or unpins it (kept in this browser; the SLD editor has its
  own setting). The icon-only sidebar is gone. The page name and status moved into the top bar, which stays in view. The load list has one toolbar line,
  and sheet and SLD fill the window. The explanation of each page opens with "About this page"; calculation pages use the full width.
- **Load list as a sheet** (`/load-list`): the PMCC and IMCC lists in an Excel-like table with dropdowns, copy and paste with Excel, fill down, sort, filter,
  find, undo and redo. Quick entry line, "Several" equal loads with running tags, your own columns, cells to check marked, calculated current, breaker and
  bus beside each load, and the SLD below. A list can also be started from empty. The Excel download now has dropdowns. See `docs/load-list-sheet.md`.
- **Change the design on the SLD page:** click a feeder to change its tag, description, type, starter, kW, current, voltage, duty or group; add, copy or
  remove feeders; undo and redo; download the changed load list. The load list itself changes, so the sizing, SLD, MCC, BOM and schedules follow.
- The load lists and settings now stay in the browser after the tab is closed (before: only until then). "Clear lists" in the sidebar removes the lists.
- **SLD editor** (`/editor`, Phase 1): symbol library (52 types, IEC and ANSI style), drag and drop, connections that follow the equipment, stretchable
  busbars, copy/paste with new tags, align, group, undo/redo, sheets, layers, dark theme, autosave in the browser, project files, PDF and SVG.
  See `docs/sld-editor.md`. Existing pages and data are unchanged.
- Transformer sizing: long load lists are many times faster (running totals instead of adding up every section again). Results are identical.
- Automatic checks on GitHub: type check, unit tests, build and solver tests on every pull request.
- README: status and roadmap brought up to date.
