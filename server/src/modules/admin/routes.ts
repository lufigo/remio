import { and, eq, isNull, sql } from "drizzle-orm";
import { readFile, statfs } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Cleanup } from "../../jobs/cleanup.js";
import type { Oidc } from "../../lib/oidc.js";
import type { Pusher } from "../../lib/push/index.js";
import type { Notifier } from "../sync/notifier.js";

type Svc = "ok" | "warn" | "down";
const patchBody = z.object({ role: z.enum(["admin", "user"]).optional(), status: z.enum(["active", "blocked"]).optional() })
  .strict().refine((b) => b.role || b.status, "nothing to change");
const TOMBSTONE_TABLES = ["lists", "list_members", "tags", "tasks", "task_tags", "completions", "attachments"];

export function adminRoutes(app: FastifyInstance, o: {
  db: Db; config: Config; oidc: Oidc; pusher?: Pusher; notifier: Notifier; cleanup: Cleanup; authenticate: any;
}) {
  const { db } = o;
  const guard = {
    preHandler: [o.authenticate, async (req: any) => { if (req.auth.role !== "admin") throw new ApiError(403, "forbidden"); }],
  };
  const userRow = async (q: any, id?: string) =>
    (await q.execute(sql`
      select u.id, u.display_name, u.role, u.status, u.last_seen_at,
        (select count(*) from list_members m where m.user_id = u.id and m.deleted_at is null)::int as lists,
        (select count(*) from devices d where d.user_id = u.id and d.revoked_at is null)::int as devices
      from users u ${id ? sql`where u.id = ${id}` : sql``} order by u.created_at`)).rows as any[];

  // ops/backup.sh writes the time of the last successful backup here
  const lastBackup = async () => {
    const t = await readFile(path.join(o.config.DATA_DIR, ".last-backup"), "utf8").catch(() => "");
    return Number.isNaN(Date.parse(t.trim())) ? null : new Date(t.trim()).toISOString();
  };

  app.post("/admin/cleanup", guard, async (req, reply) => {
    req.log.info({ admin: req.auth.userId }, "admin started cleanup");
    void o.cleanup.run().catch((e) => req.log.error({ err: e.message }, "cleanup failed"));
    return reply.code(202).send({ started: true });
  });

  app.get("/admin/stats", guard, async () => {
    const union = TOMBSTONE_TABLES.map((t) => `select deleted_at from ${t} where deleted_at is not null`).join(" union all ");
    const [r] = (await db.execute(sql`
      select
        (select count(*) from users)::int as users,
        (select count(*) from users where status = 'blocked')::int as users_blocked,
        (select count(*) from tasks where deleted_at is null)::int as tasks,
        (select count(*) from tasks where deleted_at is null and completed_at is not null)::int as done_tasks,
        (select coalesce(sum(size_bytes), 0) from attachments where status = 'uploaded' and deleted_at is null)::text as attachments_bytes,
        (select count(*) from (${sql.raw(union)}) t where deleted_at < now() - interval '30 days')::int as pending_purge,
        (select min(deleted_at) + interval '30 days' from (${sql.raw(union)}) t where deleted_at >= now() - interval '30 days') as next_purge_at,
        (select json_build_object('at', d.last_sync_at, 'device', d.name, 'user', u.display_name)
           from devices d join users u on u.id = d.user_id where d.last_sync_at is not null order by d.last_sync_at desc limit 1) as last_sync`)).rows as any[];

    const database: Svc = await db.execute(sql`select 1`).then(() => "ok" as const, () => "down" as const);
    const idp: Svc = (await o.oidc.ping()) ? "ok" : "down";
    const disk = await statfs(o.config.DATA_DIR).catch(() => null);
    const services: Record<string, Svc> = { api: "ok", database, idp };
    for (const p of ["apns", "fcm"] as const) {
      const s = o.pusher?.status[p];
      if (s && s !== "off") services[p] = s;
    }
    return {
      users: r.users, users_active: r.users - r.users_blocked, users_blocked: r.users_blocked,
      tasks: r.tasks, done_tasks: r.done_tasks,
      attachments_bytes: Number(r.attachments_bytes),
      disk_total_bytes: disk ? disk.blocks * disk.bsize : null,
      disk_free_bytes: disk ? disk.bavail * disk.bsize : null,
      services, pending_purge: r.pending_purge, next_purge_at: r.next_purge_at,
      last_sync: r.last_sync, version: process.env.APP_VERSION ?? "dev",
      last_cleanup: o.cleanup.last,
      last_backup_at: await lastBackup(),
      // tls_valid_until: TLS is terminated by the reverse proxy, the server cannot see the certificate
    };
  });

  app.get("/admin/users", guard, async () => userRow(db));

  app.patch("/admin/users/:userId", guard, async (req) => {
    const { userId } = z.object({ userId: z.string().uuid() }).parse(req.params);
    const b = patchBody.parse(req.body);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(3)`); // admin changes are rare, serialize them
      const [t] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
      if (!t) throw new ApiError(404, "not_found");
      const role = b.role ?? t.role, status = b.status ?? t.status;
      if (role !== "admin" || status !== "active") {
        const [{ n }] = (await tx.execute(sql`
          select count(*)::int as n from users where role = 'admin' and status = 'active' and id <> ${userId}`)).rows as [{ n: number }];
        if (n === 0) throw new ApiError(409, "last_admin", "at least one active admin must remain");
      }
      await tx.update(users).set({ role, status }).where(eq(users.id, userId));
    });
    req.log.info({ admin: req.auth.userId, target: userId, change: b }, "admin changed user");
    if (b.status === "blocked") { // tokens already stop working (checked per request); also drop open streams
      const devs = await db.select({ id: devices.id }).from(devices).where(eq(devices.userId, userId));
      for (const d of devs) o.notifier.closeDevice(d.id);
    }
    return (await userRow(db, userId))[0];
  });

  app.get("/admin/devices", guard, async () => {
    const rows = await db.execute(sql`
      select d.id, d.user_id, u.display_name as user_display_name, d.name, d.platform, d.app_version,
             coalesce(d.push_provider, 'none') as push_provider, d.last_sync_at
      from devices d join users u on u.id = d.user_id where d.revoked_at is null
      order by d.last_sync_at desc nulls last`);
    return rows.rows;
  });

  app.delete("/admin/devices/:deviceId", guard, async (req, reply) => {
    const { deviceId } = z.object({ deviceId: z.string().uuid() }).parse(req.params);
    const rows = await db.update(devices)
      .set({ revokedAt: new Date(), refreshTokenHash: null, pushToken: null })
      .where(and(eq(devices.id, deviceId), isNull(devices.revokedAt))).returning({ id: devices.id });
    if (!rows.length) throw new ApiError(404, "not_found");
    o.notifier.closeDevice(deviceId);
    req.log.info({ admin: req.auth.userId, device: deviceId }, "admin revoked device");
    return reply.code(204).send();
  });
}
