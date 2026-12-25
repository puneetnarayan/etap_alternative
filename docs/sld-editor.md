# SLD editor

Page `/editor`. Draws an electrically connected single-line diagram. It makes **no calculations**: ratings are shown as they are typed and are not verified.

## Use

- **Place:** drag a symbol from the library, or click it and then click on the drawing. **+** adds it already connected to the selected item; on a busbar it
  takes the next free place, and the busbar grows when it is full.
- **Connect:** drag from a terminal to another terminal or a busbar (or use the Connect tool). An item dropped so that a terminal touches another terminal
  or a busbar is connected; a two-terminal item dropped on a wire long enough for it is put into the wire.
- **Move:** connections follow. A feeder moved along a busbar takes its tapping point with it.
- **Voltage:** connected items without a voltage take it from their neighbour (behind a transformer: its secondary voltage). A typed voltage is never changed.
- **To check:** repeated or missing tags and two different voltages on one connection. More checks come with Phase 3.
- All mouse and keyboard commands: Project > Shortcuts.

## Projects

- Stored in this browser (IndexedDB `opd-editor`), saved half a second after each change. Nothing is sent to a server.
- Clearing the browser data deletes them: **Save file** (`.opd.json`) is the backup and the way to share a project.
- If another tab has saved the same project, the save is refused and you choose: keep yours as a copy, or load the other version.
- A file never overwrites a stored project; it is opened as a project of its own.

## Data model (version 2, `src/core/editor/model.ts`)

`equipment` (permanent id, type, tag, name, voltage, properties, created and modified time), `placements` (sheet, position, turn, layer, group, busbar length),
`connections` (terminal to terminal), `sheets`, `layers`. Equipment is stored once. Files are checked completely when opened and refused with a reason.
Version 1 (`src/core/schema.ts`) is the calculation model of the load flow preview and is unchanged.

## Code

`library.ts` types, symbols, terminals, fields; `geometry.ts` terminals and wire routing; `commands.ts` every change as a pure function, and undo history;
`render.ts` one drawing code for screen, SVG and PDF. Screens in `src/app/editor`.

## Limits

- 1 unit = 0.25 mm; paper A3, A2, A1 landscape. Wires are routed automatically and may cross symbols; move the items to clear them.
- An item is on one sheet; there are no links between sheets yet. No revisions, templates or schedules yet (later phases).
- PDF text supports Western European letters only.
- The generated SLD (`/sld`) is separate; opening it in the editor is planned for Phase 4.
