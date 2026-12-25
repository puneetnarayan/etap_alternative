# Layout views

The top bar has four buttons, **View: Classic | A · Guided | B · Drawing workspace | C · Tabbed pages**. The choice is kept in this
browser (`localStorage`, key `opd:view:v1`). All views show the same data and use the same calculations; only the layout differs.

| View | What it adds |
|---|---|
| Classic | The original layout (default). Sidebar clicks on a tab start its Excel download, as before. |
| A · Guided | Work-order sidebar (1 Inputs, 2 Sizing, 3 Selection, 4 Outputs) with status badges, project bar (loaded files), breadcrumb with status chips, a dashboard as home, one **Export** menu, search / go-to (Ctrl+K). Opening a page never starts a download. |
| B · Drawing workspace | As A, with the sidebar hidden at first and an SLD workspace: set list, zoom (wheel, buttons) and pan (drag), tabs Drawing / Feeder schedule / BOQ matrix / Notes and legend, options and downloads in a side panel. |
| C · Tabbed pages | As A, with tabs: Transformer sizing (Result / Settings and assumptions), SLD (Drawings / BOQ matrix / Notes and legend), IMCC Design (IMCC boards / Settings / PMCC feeders / Input) BOM (Items / Action items / Notes), MCC (Results / To check / Assumptions) and Design basis (System and motors / Starters / Breakers / CT, PROFINET, spare runs / Incomer ACB / Cables). |

Notes:
- View C remembers the selected tab of each page for the browser tab (`sessionStorage`, keys `opd:tab:<page>`). Arrow keys, Home and End move between tabs.
- Sidebar: **📌 Pinned** keeps it beside the page. Unpinned, it is hidden and pops up when you point at ☰ (or click, tap or press Enter on it); it closes when you leave it,
  choose a page or press Esc. The choice is kept in this browser (`localStorage`, key `opd:nav:v1`: `main`, and `editor` for the SLD editor). Under 800 px it cannot be pinned.
- The top bar stays in view. Its height is in the CSS variable `--top`; pages that fill the window (load list, SLD workspace, sidebar) use it.
- `PageHead` gives a page its one-line title with the explanation folded away. A warning that must stay visible goes in `note`.
- MCC "To check" lists the loads that need a breaker review, an ACB rating check, or more input data.
- Badges and the dashboard figures are computed from the loaded files and the settings (sets, worst set loading, incomer ACB, feeders
  drawn, IMCC incomers; "defaults / edited" compares the design basis with the built-in values). The open-items list on the dashboard is a fixed list of
  the project's standing reminders (see `OPEN_ITEMS.md`), not computed.
- The Export menu starts the same downloads that exist on the pages. The SLD ones run on the SLD page (they need its model).
- Not done yet: click a feeder on the drawing to see its details; an "everything (zip)" download.
