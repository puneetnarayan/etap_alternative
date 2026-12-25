# Changelog

## Unreleased

- **SLD editor** (`/editor`, Phase 1): symbol library (52 types, IEC and ANSI style), drag and drop, connections that follow the equipment, stretchable
  busbars, copy/paste with new tags, align, group, undo/redo, sheets, layers, dark theme, autosave in the browser, project files, PDF and SVG.
  See `docs/sld-editor.md`. Existing pages and data are unchanged.
- Transformer sizing: long load lists are many times faster (running totals instead of adding up every section again). Results are identical.
- Automatic checks on GitHub: type check, unit tests, build and solver tests on every pull request.
- README: status and roadmap brought up to date.
