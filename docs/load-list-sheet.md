# Load list sheet

Page **Load list** (`/load-list`), tabs PMCC and IMCC. It edits the same list that is uploaded, so sizing, SLD, MCC list, BOM and schedules follow. The list is kept
in the browser; "Download Excel" gives a file that can be uploaded again.

- **Colours:** yellow = your entries, purple = your own columns, grey = calculated (preliminary, cannot be typed), orange = to check, hatched = not used for this type.
- **New rows:** type in the last line, paste from Excel, use Quick entry, or "+ Several…". A new row takes the voltage of the row above and Working duty. kW alone makes it
  a motor, amps alone a feeder. Everything can be changed.
- **Unfinished rows** are allowed and marked. The calculation leaves them out, or reports them, as it does for an uploaded list.
- **Own columns** are stored in the list. Names that the calculation reads (kW, Type, Voltage ...) are refused. Their dropdown choices are kept in the browser and
  written to the Excel download; they are not read back from an uploaded file.
- **Sort and filter** change the view only. Copying a row leaves the tag out.
- IMCC incomers added to the PMCC list by the app are not shown in the sheet.

## For developers

- `src/app/grid/SheetGrid.tsx`: the table. It knows nothing about loads: a page gives columns, lines and `onEdit`. Only visible rows are drawn.
  **Rule: every table that the user fills in uses this component.**
- `src/core/load-grid.ts`: fields, cell changes, checks, quick entry, several loads (tests in `load-grid.test.ts`).
- `src/app/useListEdit.ts`: a list with undo and redo (100 steps, until the page is reloaded).

## Excel file back into the table

Download the list, change it in Excel, save, and drop the file on the table (`compareLists` in `src/core/list-compare.ts`). The file takes the place of the list
as one undo step. Rows are matched by tag, then by equal values, then by description, then by position, so inserted, removed or moved rows do not make other
rows look changed. A file whose name says it belongs to the other list, or without the required columns, is refused and nothing changes.

## Boxes for the files (`src/app/LoadListZones.tsx`)

One box for the PMCC and one for the IMCC list, on Home (all views) and on the Load list page (button ⬆ when a list is open). The headers come from `checkHeaders` in `src/core/intake.ts`: orange = required, white = optional, green = found, red = missing. The box decides which list a file is; a file whose name says the other list is asked about first. A file without a required column is refused and the list in use stays; an IMCC file without W/S is loaded, with a warning. The box in the sidebar still goes by the file name.
