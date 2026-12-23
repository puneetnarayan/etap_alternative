# Layout views

The top bar has four buttons, **View: Classic | A · Guided | B · Drawing workspace | C · Tabbed pages**. The choice is kept in this
browser (`localStorage`, key `opd:view:v1`). All views show the same data and use the same calculations; only the layout differs.

| View | What it adds |
|---|---|
| Classic | The original layout (default). Sidebar clicks on a tab start its Excel download, as before. |
| A · Guided | Work-order sidebar (1 Inputs, 2 Sizing, 3 Selection, 4 Outputs) with status badges, project bar (loaded files), breadcrumb with status chips, a dashboard as home, one **Export** menu, search / go-to (Ctrl+K). Opening a page never starts a download. |
| B · Drawing workspace | As A, with the icon-only sidebar (the ☰ button opens it) and an SLD workspace: set list, zoom (wheel, buttons) and pan (drag), tabs Drawing / Feeder schedule / BOQ matrix / Notes and legend, options and downloads in a side panel. |
| C · Tabbed pages | As A, with tabs: Transformer sizing (Result / Settings and assumptions), SLD (Drawings / BOQ matrix / Notes and legend), IMCC Design (IMCC boards / Settings / PMCC feeders / Input) and BOM (Items / Action items / Notes). |

Notes:
- Badges and the dashboard figures are computed from the loaded files and the settings (sets, worst set loading, incomer ACB, feeders
  drawn, IMCC incomers; "defaults / edited" compares the design basis with the built-in values). The open-items list on the dashboard is a fixed list of
  the project's standing reminders (see `OPEN_ITEMS.md`), not computed.
- The Export menu starts the same downloads that exist on the pages. The SLD ones run on the SLD page (they need its model).
- Not done yet: click a feeder on the drawing to see its details; tabs on the MCC and Design basis pages; an "everything (zip)" download.
