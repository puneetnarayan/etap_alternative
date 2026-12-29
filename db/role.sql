-- Rights of the login that the app uses (create it first: create role power_app login password '...').
-- It cannot change the layout app's equipment, cable rows, room data or settings.
grant usage on schema public, power to power_app;
grant select on public.projects, public.departments, public.ecrs, public.equipment, public.cable_records to power_app;
grant insert (id, name), update (name) on public.projects to power_app;
grant insert (id, project_id, name, position), update (name, version, removed_at, updated_at) on public.ecrs to power_app;
grant select, insert, update on power.panels, power.ecr_design, power.settings, power.removed_projects to power_app;
grant select, insert, delete on power.login_failures to power_app;
grant select, insert, update on power.login to power_app;
