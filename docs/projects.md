# Projects, ECRs and panels

Project / department → ECR (electrical control room) → PMCCs, IMCC lists and transformers.

- **PMCC:** one load list and its own transformer sizing settings. **IMCC list:** one load list; the app makes as many IMCCs from it as the loads need.
  IMCC numbers run through all lists of the ECR. The incomer ACB, the limit and own ratings belong to the list.
- **Feeds:** each IMCC incomer is an outgoing of a PMCC in the same ECR; without a choice, the first PMCC. Incomer 1 is counted in its PMCC. Incomer 2 is standby
  and not counted. When it stands on another PMCC than Incomer 1, that PMCC would take the load if the other one fails: the load is shown there as "alternate",
  and is a point to check. It is not in the sizing.
- **Transformers:** number, rating, bus and loading come from the sizing. Tag, voltage ratio, vector group, impedance, make and remarks are typed; blank means not
  given. If the sizing changes and a transformer goes away, its typed details stay, marked "not in the design".
- **Status:** *over the limit* (a set or an incomer), *n to check*, *calculated*, *no load list*. "Calculated" is not a verified or approved design.
- The design basis is common to all projects. A project file carries the values it was made with; on opening, the app asks before it uses other ones.

## Where the data is

In the team database where one is set up (`docs/database.md`). Otherwise, and for the practice project, in the browser: IndexedDB `opd-projects`, one record per project. Every change is applied to the latest stored version, so two tabs can work on two panels. 💾 in
the top bar shows that a project has changes not saved to a file. Project files are JSON (`open-power-design-projects`, version 1); a value that is out of
range falls back to its default when a file is opened. The sample files live in the practice project, which is not listed or counted.

## In the code

`src/core/plant.ts` (types, results, file), `src/core/ecr-workbook.ts` (Excel), `src/app/projects/` (store, pages; `remote.ts` database, `db.ts` browser), `src/server/` and `src/app/api/` (server). The calculation pages work on the open PMCC and
IMCC list under the same browser keys as before; `keep.ts` reports each write to the store, which puts it into the open panel. Opening another panel
copies it to those keys and mounts the page again.
