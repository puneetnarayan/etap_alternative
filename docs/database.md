# Database

The projects are in a Postgres database (Neon) that this app shares with the layout app. Without a database (own copy of the app, preview, tests) the projects stay
in the browser, as before; there is no login then.

## Set up

1. Run `db/schema.sql` in the database. It needs the tables of the layout app and only adds a schema `power`; running it again is safe.
2. Create the login of the app: `create role power_app login password '…'`, then run `db/role.sql`.
3. Server settings (Vercel: project → Settings → Environment Variables, Production, type Sensitive), then deploy again:
   - `DATABASE_URL`: connection string of `power_app`, pooled, with `sslmode=verify-full`.
   - `APP_PASSWORD`: the shared password, at least 8 characters; make it long. A new password logs everyone out. With a database and no password the app stays closed.
4. For the "Reset password" button (without these it is not shown): `RESEND_API_KEY` (Resend, sending access only), `RESET_EMAIL_FROM` (an address of a domain
   verified there), `RESET_EMAIL_TO` (the only address that gets the link) and `APP_URL` (web address of the app, for the link).

## What is where

| Data | Table | This app |
| --- | --- | --- |
| Projects, ECRs (names) | `public.projects`, `public.ecrs` | adds; renames and removes only those without layout data |
| Departments, layout equipment, cable rows | `public.departments`, `equipment`, `cable_records` | reads the department name, transformers and panels; has no right to change them |
| PMCC and IMCC lists with their settings | `power.panels` | one row each |
| IMCC feeds, typed transformer and equipment details, feeders switch | `power.ecr_design` | one row per ECR |
| Design basis | `power.settings` | one for all projects |
| Equipment library and own fields | `power.settings` | one for all projects (`docs/equipment.md`) |
| Password chosen with a reset link | `power.login` | one row: a salted hash, not the password |
| Practice project, SLD editor drawings, view and drawing style | – | stay in the browser |

Nothing is erased: removed projects, ECRs and lists get a mark and are hidden. The layout app has no login of its own, so project and ECR names can be seen by anyone
who can open it. The `power` tables are not reachable through it.

## Saving

A change is sent about a second after typing and shown as "Saving…", "Saved" or "Not saved" in the top bar. Only what changed is sent, in one transaction. Every
row has a revision: when someone else saved first, the app reads their version and makes the change again on it. When both changed the same load list, the app asks
which one to keep. Unsaved changes are kept in the browser and sent again when the connection is back. Changes of others are read when the window gets the focus,
and every 45 seconds while somebody works in it.

One request can hold about 4 MB (limit of Vercel), so a single load list has to be smaller.

## Security

Signed cookie (HttpOnly, 30 days), eight wrong passwords per address in 15 minutes, requests from other websites refused.
The reset link works once and for 30 minutes, goes only to `RESET_EMAIL_TO`, and at most five are sent in an hour. The new password logs everyone out and replaces
`APP_PASSWORD`, until that setting is changed: then the setting counts again. Everyone with the password has the same
rights, and the app does not record who changed what.

## Tests

`TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm test` runs the database tests in a database of their own, which is dropped afterwards. Without it they
are skipped. The pull request checks run them.
