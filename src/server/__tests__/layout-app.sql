-- What the layout app has in the shared database (its own db/schema.sql), as far as this app reads or adds to it. For the tests only.
create table public.projects(id uuid primary key default gen_random_uuid(), name text not null check (btrim(name)<>''), created_at timestamptz not null default now());
create unique index projects_name on public.projects(lower(name));
create table public.departments(id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz not null default now());
create table public.ecrs(id uuid primary key, project_id uuid not null references public.projects(id), department_id uuid references public.departments(id), name text not null, position int not null default 0,
 building text, room_x int, room_y int, settings jsonb not null default '{}', more jsonb not null default '{}', version int not null default 1, removed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.equipment(id bigint generated always as identity primary key, ecr_id uuid not null references public.ecrs(id) on delete cascade, kind text not null, position int not null, tag text, type text, service text,
 width numeric, depth numeric, height numeric, floor int, data jsonb not null, unique(ecr_id,kind,position));
create table public.cable_records(id bigint generated always as identity primary key, ecr_id uuid not null references public.ecrs(id) on delete cascade, table_name text not null, position int not null, data jsonb not null, unique(ecr_id,table_name,position));
