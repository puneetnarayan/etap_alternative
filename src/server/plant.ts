import { z } from "zod";
import type { Query } from "./db";

/** Reads and writes the projects, ECRs and panels. `src/app/projects/remote.ts` is the browser side; tables: db/schema.sql. */
const uuid = z.uuid(), key = z.string().regex(/^[\w-]{1,60}$/), name = z.string().trim().min(1).max(200), rev = z.number().int().min(0), json = z.record(z.string(), z.unknown());
const OP = z.discriminatedUnion("op", [
  z.object({ op: z.literal("project.add"), id: uuid, name }), z.object({ op: z.literal("project.rename"), id: uuid, name }), z.object({ op: z.literal("project.remove"), id: uuid }),
  z.object({ op: z.literal("ecr.add"), id: uuid, project: uuid, name }), z.object({ op: z.literal("ecr.rename"), id: uuid, name, rev }), z.object({ op: z.literal("ecr.remove"), id: uuid }),
  z.object({ op: z.literal("design"), ecr: uuid, auto: z.boolean(), feeds: json, trafos: json, /** Not sent by a page that is still open from before. */ equipment: json.optional(), rev }),
  z.object({ op: z.literal("panel"), ecr: uuid, id: key, kind: z.enum(["pmcc", "imcc"]), tag: z.string().trim().min(1).max(60), position: z.number().int(), data: json, rev }),
  z.object({ op: z.literal("panel.remove"), ecr: uuid, id: key, rev }),
  z.object({ op: z.literal("settings"), key: z.enum(["design-basis", "equipment-library"]), data: json, rev }),
]);
export const OPS = z.array(OP).min(1).max(500);
export type Op = z.infer<typeof OP>;

/** The change does not fit what is stored: somebody else changed it first (409), or it is not allowed (400). */
export class Refused extends Error { constructor(message: string, readonly status: 400 | 409) { super(message); } }

/** The layout app has saved something for this ECR: its name and existence are its business. */
const LAYOUT = "(e.more<>'{}'::jsonb or exists(select 1 from public.equipment q where q.ecr_id=e.id) or exists(select 1 from public.cable_records q where q.ecr_id=e.id))";

/** All projects with their ECRs and panels, by number and revision only. */
export async function readIndex(q: Query) {
  const [projects, ecrs, panels, settings] = await Promise.all([
    q("select p.id, p.name, p.created_at from public.projects p where not exists(select 1 from power.removed_projects r where r.project_id=p.id) or exists(select 1 from public.ecrs e where e.project_id=p.id and e.removed_at is null) order by p.created_at, p.id"),
    q(`select e.id, e.project_id project, e.name, e.version rev, coalesce(d.name,'') department, ${LAYOUT} layout, coalesce(x.rev,0) design, greatest(e.updated_at,x.updated_at) at from public.ecrs e left join public.departments d on d.id=e.department_id left join power.ecr_design x on x.ecr_id=e.id where e.removed_at is null order by e.position, e.created_at, e.id`),
    q("select n.ecr_id ecr, n.id, n.rev, n.updated_at at from power.panels n join public.ecrs e on e.id=n.ecr_id where n.removed_at is null and e.removed_at is null order by n.position, n.id"),
    q("select key, rev from power.settings"),
  ]);
  return { projects, ecrs, panels, settings };
}
/** The full data of one ECR, and the transformers that the layout app has for it. */
export async function readEcr(q: Query, id: string) {
  const [design, panels, trafos, items] = await Promise.all([
    q("select auto, feeds, trafos, equipment, rev from power.ecr_design where ecr_id=$1", [id]),
    q("select id, kind, tag, data, rev from power.panels where ecr_id=$1 and removed_at is null order by position, id", [id]),
    q("select tag, type, data->>'rating' rating, data->>'feeds' feeds from public.equipment where ecr_id=$1 and kind='transformers' and tag is not null order by position", [id]),
    q("select kind, tag, coalesce(type,'') type, coalesce(service,'') service, coalesce(data->>'feeds','') feeds, width::float8 w, depth::float8 d, height::float8 h, floor from public.equipment where ecr_id=$1 and kind in ('panels','transformers') and btrim(tag)<>'' order by kind desc, position", [id]),
  ]);
  return { design: design[0] ?? null, panels, trafos, items };
}
export const readSetting = async (q: Query, k: string) => (await q("select data, rev from power.settings where key=$1", [k]))[0] ?? null;

const CHANGED = "This was changed by someone else in the meantime.";
const one = (rows: unknown[], message = CHANGED, status: 400 | 409 = 409) => { if (!rows.length) throw new Refused(message, status); };

async function apply(q: Query, o: Op): Promise<void> {
  const layout = async (where: string, id: string, what: string) => { if ((await q(`select 1 from public.ecrs e where ${where}=$1 and e.removed_at is null and ${LAYOUT}`, [id])).length) throw new Refused(`The layout app uses this ${what}. Rename or remove it there.`, 400); };
  switch (o.op) {
    case "project.add": await q("insert into public.projects(id,name) values($1,$2)", [o.id, o.name]); return;
    case "project.rename": await layout("e.project_id", o.id, "project"); one(await q("update public.projects set name=$2 where id=$1 returning 1", [o.id, o.name]));
      await q("update public.ecrs set version=version+1 where project_id=$1 and removed_at is null", [o.id]); return; // the layout app finds projects by name: an open copy there must ask first
    case "project.remove": await layout("e.project_id", o.id, "project");
      await q("update public.ecrs set removed_at=now(), version=version+1, updated_at=now() where project_id=$1 and removed_at is null", [o.id]);
      await q("insert into power.removed_projects(project_id) values($1) on conflict do nothing", [o.id]);
      await q("update public.projects set name=left(name,150)||' (removed '||to_char(now(),'YYYY-MM-DD HH24:MI:SS.MS')||')' where id=$1", [o.id]); return; // the name is free again
    case "ecr.add": one(await q("select 1 from public.projects p where id=$1 and not exists(select 1 from power.removed_projects r where r.project_id=p.id)", [o.project]));
      await q("insert into public.ecrs(id,project_id,name,position) values($1,$2,$3,(select coalesce(max(position)+1,0) from public.ecrs where project_id=$2))", [o.id, o.project, o.name]); return;
    case "ecr.rename": await layout("e.id", o.id, "ECR"); one(await q("update public.ecrs set name=$2, version=version+1, updated_at=now() where id=$1 and version=$3 and removed_at is null returning 1", [o.id, o.name, o.rev])); return;
    case "ecr.remove": await layout("e.id", o.id, "ECR"); await q("update public.ecrs set removed_at=now(), version=version+1, updated_at=now() where id=$1 and removed_at is null", [o.id]); return;
    case "design": one(await q("select 1 from public.ecrs where id=$1 and removed_at is null", [o.ecr]));
      one(await q(`insert into power.ecr_design(ecr_id,auto,feeds,trafos,equipment,rev) select $1,$2,$3,$4,coalesce($6::jsonb,'{}'),1 where $5=0 or exists(select 1 from power.ecr_design where ecr_id=$1)
        on conflict (ecr_id) do update set auto=excluded.auto, feeds=excluded.feeds, trafos=excluded.trafos, equipment=coalesce($6::jsonb,ecr_design.equipment), rev=ecr_design.rev+1, updated_at=now() where ecr_design.rev=$5 returning 1`, [o.ecr, o.auto, JSON.stringify(o.feeds), JSON.stringify(o.trafos), o.rev, o.equipment ? JSON.stringify(o.equipment) : null])); return;
    case "panel": one(await q("select 1 from public.ecrs where id=$1 and removed_at is null", [o.ecr]));
      if (o.rev === 0) one(await q("insert into power.panels(ecr_id,id,kind,tag,position,data) values($1,$2,$3,$4,$5,$6) on conflict (ecr_id,id) do update set tag=excluded.tag, position=excluded.position, data=excluded.data, rev=1, removed_at=null, updated_at=now() where panels.removed_at is not null and panels.kind=excluded.kind returning 1", [o.ecr, o.id, o.kind, o.tag, o.position, JSON.stringify(o.data)]));
      else one(await q("update power.panels set tag=$3, position=$4, data=$5, rev=rev+1, updated_at=now() where ecr_id=$1 and id=$2 and rev=$6 and removed_at is null returning 1", [o.ecr, o.id, o.tag, o.position, JSON.stringify(o.data), o.rev]));
      return;
    case "panel.remove": one(await q("update power.panels set removed_at=now(), rev=rev+1, updated_at=now() where ecr_id=$1 and id=$2 and rev=$3 and removed_at is null returning 1", [o.ecr, o.id, o.rev])); return;
    case "settings": one(await q(`insert into power.settings(key,data,rev) select $1,$2,1 where $3=0 or exists(select 1 from power.settings where key=$1)
        on conflict (key) do update set data=excluded.data, rev=settings.rev+1, updated_at=now() where settings.rev=$3 returning 1`, [o.key, JSON.stringify(o.data), o.rev]));
  }
}
/** Applies the changes in order; call it in a transaction, so that a refused one leaves nothing behind. */
export async function applyOps(q: Query, ops: readonly Op[]): Promise<void> {
  try { for (const o of ops) await apply(q, o); } catch (e) {
    if ((e as { code?: string }).code !== "23505") throw e; // unique_violation
    throw (e as { constraint?: string }).constraint === "projects_name" ? new Refused("A project with this name is already in the database.", 400) : new Refused(CHANGED, 409);
  }
}
