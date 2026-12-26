# Open Power Design

Open-source electrical network design for **industrial plants**, **IEC** conventions, hosted on Vercel.
Early-stage: this is an independent project, not affiliated with ETAP.

## Status

Working today: transformer sizing, MCC list and breaker selection, IMCC design, BOM, generated single-line diagrams and schedules, all from an Excel
load list. In progress: an SLD editor with saved projects (Phase 1 of the roadmap below). All results are preliminary until an engineer has checked them.

- `src/core` holds the engineering logic (pure functions, no screens), `src/app` the pages.
- `src/core/library.ts` entries are **illustrative placeholders, not standard or datasheet data.**
- Every pull request runs the type check, the tests and the build (`.github/workflows/ci.yml`).
- Changes are listed in `CHANGELOG.md`, pending engineering questions in `OPEN_ITEMS.md`.

```
npm install
npm test          # unit tests
npm run typecheck
npm run dev
```

## Tools

- **Projects / departments** (`/`) and **ECR** (`/ecr`): project > ECR > PMCCs, IMCC lists and transformers. Kept in a Postgres database behind a password, or in your browser when none is set up. See `docs/projects.md` and `docs/database.md`.
- **IMCC Design** (`/imcc`): separate design from the IMCC load list (working loads, incomer limit 1000 A, number of IMCCs from the loads). Files are identified by name (PMCC... / IMCC...); linked to the PMCC design only by the sidebar switch "Automatic PMCC feeders". Samples: `public/PMCC_sample_load_list.xlsx`, `public/IMCC_sample_load_list.xlsx`. See `docs/imcc.md` and `OPEN_ITEMS.md`.
- **Transformer sizing** (`/transformers`): add an Excel load list named PMCC... (top of the sidebar), get the number (2 or 3) and rating of 6.6 kV transformers, the load distribution per combination, and an Excel report. Rules: `docs/transformer-sizing.md`. Sample file: `public/PMCC_sample_load_list.xlsx`.
- **Equipment** (`/equipment`): nameplate data, make and dimensions of transformers and panels, breakers, motors, VFDs, CTs and relays. See `docs/equipment.md`.
- **Connections** (`/connections`): what supplies an item, what it supplies, and what loses its supply when it is switched off. See `docs/connections.md`.
- **Library** (`/library`): your own standard equipment, entered once for all projects and put into the items you choose. It starts empty.
- **MCC Load List / Breaker Selection** (`/mcc-load-list`, sidebar): builds an Excel workbook with currents and preliminary MCCB / EDO ACB selections from the load list. Rules: `docs/mcc-load-list.md`.
- **SLD editor** (`/editor`): draw, connect and save your own single-line diagrams. Projects stay in your browser and in project files. See `docs/sld-editor.md`.
- **BOM** (`/bom`, sidebar): one unit BOM per unique item (type + rating) from the load list, cloned from the unit-BOM template. Rules: `docs/bom.md`.

## Roadmap

1. SLD editor, project saving and symbol library
2. Equipment properties and data management
3. Connectivity: tracing and checks
4. Switchboard templates
5. Schedules and reports from the drawing
6. Excel import/export and automatic SLD
7. Revisions and engineering checks
8. Advanced automation; preparation for studies

Not in the present scope: fault level, load flow, protection coordination, arc flash, motor-starting and other network calculations.
(The existing load flow page is a preview on a built-in sample and stays as it is.)

## Licence

MIT. Dependencies must be under free/open-source licences.
