-- Tables of Open Power Design in the shared Neon database "puneet-cad". Safe to run again: it only adds what is missing.
-- projects, departments, ecrs and equipment (schema public) belong to the layout app; this app adds projects and ECRs there and reads the rest.
create schema if not exists power;

-- One row per PMCC or IMCC list. data: PMCC {list, sizing, hv}, IMCC {list, acb, inc, own}. Removed rows are kept and only hidden.
create table if not exists power.panels(
 ecr_id uuid not null references public.ecrs(id),
 id text not null,
 kind text not null check (kind in ('pmcc','imcc')),
 tag text not null,
 position int not null default 0,
 data jsonb not null,
 rev int not null default 1,                  -- goes up with every save, so two people cannot overwrite each other unseen
 removed_at timestamptz,
 updated_at timestamptz not null default now(),
 primary key(ecr_id,id));

-- What belongs to the ECR as a whole: the feeders switch, which PMCC feeds which IMCC incomer, the typed transformer details.
create table if not exists power.ecr_design(
 ecr_id uuid primary key references public.ecrs(id),
 auto boolean not null default true,
 feeds jsonb not null default '{}',
 trafos jsonb not null default '{}',
 rev int not null default 1,
 updated_at timestamptz not null default now());
alter table power.ecr_design add column if not exists equipment jsonb not null default '{}'; -- typed details of the equipment, by item

create table if not exists power.settings(
 key text primary key,                        -- design-basis, equipment-library
 data jsonb not null,
 rev int not null default 1,
 updated_at timestamptz not null default now());

create table if not exists power.removed_projects(
 project_id uuid primary key references public.projects(id),
 removed_at timestamptz not null default now());

-- Wrong passwords, to slow down guessing. who is a keyed hash of the address, not the address.
create table if not exists power.login_failures(who text not null, at timestamptz not null default now());
create index if not exists login_failures_at on power.login_failures(at);

-- The password chosen with a reset link, as a salted hash (never the password). setting: keyed mark of the APP_PASSWORD at that time; when that setting changes, it counts again.
create table if not exists power.login(
 id int primary key default 1 check (id=1),
 hash text not null,
 setting text not null,
 updated_at timestamptz not null default now());
