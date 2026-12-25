# Changelog

## Unreleased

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
