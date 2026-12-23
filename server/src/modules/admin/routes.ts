import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { readFile, statfs } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Db } from "../../db/index.js";
import { authTokens, davProfileLinks, devices, users } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import type { Cleanup } from "../../jobs/cleanup.js";
import type { Mailer } from "../../lib/mail.js";
import { normalizeEmail, type Oidc } from "../../lib/oidc.js";
import { createLink, linkMail, linkUrl } from "../auth/links.js";
import { authSettings, setAuthSettings } from "../auth/settings.js";
import { calendarSettings, IMPORT_HARD_MAX_MB, REFRESH_RANGE, SUBSCRIPTIONS_HARD_MAX, setCalendarSettings } from "../calendar/settings.js";
import type { Pusher } from "../../lib/push/index.js";
import type { Notifier } from "../sync/notifier.js";

type Svc = "ok" | "warn" | "down";
const patchBody = z.object({ role: z.enum(["admin", "user"]).optional(), status: z.enum(["active", "blocked"]).optional() })
  .strict().refine((b) => b.role || b.status, "nothing to change");
const authPatch = z.object({ local: z.boolean(), registration: z.boolean(), verify_email: z.boolean() }).partial().strict();
const inviteBody = z.object({ email: z.string().max(254), name: z.string().trim().min(1).max(100).optional() });
const TOMBSTONE_TABLES = ["lists", "list_members", "tags", "tasks", "task_tags", "completions", "attachments"];

export function adminRoutes(app: FastifyInstance, o: {
  db: Db; config: Config; oidc: Oidc | null; mailer: Mailer; pusher?: Pusher; notifier: Notifier; cleanup: Cleanup; authenticate: any;
}) {
  const { db } = o;
  const guard = {
    preHandler: [o.authenticate, async (req: any) => { if (req.auth.role !== "admin") throw new ApiError(403, "forbidden"); }],
  };
  const userRow = async (q: any, id?: string) =>
    (await q.execute(sql`
      select u.id, u.display_name, u.email, u.role, u.status, u.last_seen_at,
        u.password_hash is not null as has_password, u.oidc_sub is not null as oidc,
        (select count(*) from list_members m where m.user_id = u.id and m.deleted_at is null)::int as lists,
        (select count(*) from devices d where d.user_id = u.id and d.revoked_at is null)::int as devices
      from users u where u.status <> 'deleted' ${id ? sql`and u.id = ${id}` : sql``} order by u.created_at`)).rows as any[];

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

  // the Notifications card of the overview (D-114)
  const pushState = async () => {
    const info = o.pusher?.info?.();
    const days = (await db.execute(sql`
      select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(p.sent), 0)::int as sent, coalesce(sum(p.errors), 0)::int as errors
      from generate_series((now() at time zone 'utc')::date - 29, (now() at time zone 'utc')::date, interval '1 day') d
      left join push_daily p on p.day = d::date group by d order by d`)).rows as { day: string; sent: number; errors: number }[];
    const [dev] = (await db.execute(sql`
      select count(*) filter (where push_token is not null and push_provider = 'apns')::int as apns,
             count(*) filter (where push_token is not null and push_provider = 'fcm')::int as fcm,
             count(*) filter (where push_token is not null and push_provider = 'unifiedpush')::int as unifiedpush,
             count(*) filter (where push_token is null and platform not in ('web', 'caldav'))::int as none
      from devices where revoked_at is null`)).rows as { apns: number; fcm: number; unifiedpush: number; none: number }[];
    const status = o.pusher?.status;
    return {
      channels: info?.channels ?? { apns: "off", fcm: "off" },
      down: (["apns", "fcm"] as const).filter((p) => status?.[info?.channels[p] === "relay" ? "relay" : p] === "down"),
      checked_at: info?.checked_at ?? null,
      relay: status && status.relay !== "off" ? { status: status.relay, info: info?.relay ?? null } : null,
      devices: dev!, days,
    };
  };

  app.post("/admin/push/check", guard, async () => {
    await o.pusher?.check();
    return pushState();
  });

  app.get("/admin/stats", guard, async () => {
    const union = TOMBSTONE_TABLES.map((t) => `select deleted_at from ${t} where deleted_at is not null`).join(" union all ");
    const [r] = (await db.execute(sql`
      select
        (select count(*) from users where status <> 'deleted')::int as users,
        (select count(*) from users where status = 'blocked')::int as users_blocked,
        (select count(*) from tasks where deleted_at is null)::int as tasks,
        (select count(*) from tasks where deleted_at is null and completed_at is not null)::int as done_tasks,
        (select coalesce(sum(size_bytes), 0) from attachments where status = 'uploaded' and deleted_at is null)::text as attachments_bytes,
        (select count(*) from (${sql.raw(union)}) t where deleted_at < now() - interval '30 days')::int as pending_purge,
        (select min(deleted_at) + interval '30 days' from (${sql.raw(union)}) t where deleted_at >= now() - interval '30 days') as next_purge_at,
        (select json_build_object('at', d.last_sync_at, 'device', d.name, 'user', u.display_name)
           from devices d join users u on u.id = d.user_id where d.last_sync_at is not null order by d.last_sync_at desc limit 1) as last_sync`)).rows as any[];

    const database: Svc = await db.execute(sql`select 1`).then(() => "ok" as const, () => "down" as const);
    const disk = await statfs(o.config.DATA_DIR).catch(() => null);
    const services: Record<string, Svc> = { api: "ok", database };
    if (o.oidc) services.idp = (await o.oidc.ping()) ? "ok" : "down";
    return {
      users: r.users, users_active: r.users - r.users_blocked, users_blocked: r.users_blocked,
      tasks: r.tasks, done_tasks: r.done_tasks,
      attachments_bytes: Number(r.attachments_bytes),
      disk_total_bytes: disk ? disk.blocks * disk.bsize : null,
      disk_free_bytes: disk ? disk.bavail * disk.bsize : null,
      services, push: await pushState(), pending_purge: r.pending_purge, next_purge_at: r.next_purge_at,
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
      if (!t || t.status === "deleted") throw new ApiError(404, "not_found");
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
      await db.delete(davProfileLinks).where(eq(davProfileLinks.userId, userId)); // and links to calendar profiles (D-106)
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
      .where(and(eq(devices.id, deviceId), isNull(devices.revokedAt))).returning({ id: devices.id, userId: devices.userId });
    if (!rows.length) throw new ApiError(404, "not_found");
    await db.delete(davProfileLinks).where(eq(davProfileLinks.userId, rows[0]!.userId)); // D-106
    o.notifier.closeDevice(deviceId);
    req.log.info({ admin: req.auth.userId, device: deviceId }, "admin revoked device");
    return reply.code(204).send();
  });

  // Sign-in methods (D-075): local accounts, open sign-up, email verification
  const settings = () => authSettings(db, { oidc: !!o.oidc, mail: o.mailer.enabled });
  const authState = async (adminId: string) => {
    const s = await settings();
    const [me] = await db.select({ oidc: users.oidcSub }).from(users).where(eq(users.id, adminId));
    return {
      local: s.local, registration: s.registration, verify_email: s.verifyEmail,
      oidc: o.oidc ? { name: o.oidc.name, issuer: o.oidc.issuer } : null,
      smtp: o.mailer.enabled,
      // switching local accounts off must not lock this admin out
      can_disable_local: !!o.oidc && !!me?.oidc,
    };
  };

  app.get("/admin/auth", guard, async (req) => authState(req.auth.userId));

  app.patch("/admin/auth", guard, async (req) => {
    const b = authPatch.parse(req.body);
    const now = await authState(req.auth.userId);
    if (b.local === false && !now.can_disable_local) throw new ApiError(409, "local_required", "sign in with OIDC first");
    if (b.verify_email && !now.smtp) throw new ApiError(409, "smtp_required");
    await setAuthSettings(db, { local: b.local, registration: b.registration, verifyEmail: b.verify_email });
    req.log.info({ admin: req.auth.userId, change: b }, "admin changed sign-in settings");
    return authState(req.auth.userId);
  });

  // Calendar (D-096): public ICS export switch, the import size limit, subscriptions on or off and their limits
  const calendarState = async () => {
    const c = await calendarSettings(db);
    return {
      ics_export: c.icsExport, import_max_mb: c.importMaxMb, import_hard_max_mb: IMPORT_HARD_MAX_MB,
      external: c.external, subscriptions_max: c.subscriptionsMax, refresh_min_min: c.refreshMinMin, caldav_server: c.caldavServer,
      imip: c.imip, free_busy: c.freeBusy, bookings: c.bookings, smtp: o.mailer.enabled,
    };
  };
  const calendarPatch = z.object({
    ics_export: z.boolean(), import_max_mb: z.number().int().min(1).max(IMPORT_HARD_MAX_MB),
    external: z.boolean(), subscriptions_max: z.number().int().min(0).max(SUBSCRIPTIONS_HARD_MAX),
    refresh_min_min: z.number().int().min(REFRESH_RANGE.min).max(REFRESH_RANGE.max), caldav_server: z.boolean(),
    imip: z.boolean(), free_busy: z.boolean(), bookings: z.boolean(),
  }).partial().strict();
  app.get("/admin/calendar", guard, async () => calendarState());
  app.patch("/admin/calendar", guard, async (req) => {
    const b = calendarPatch.parse(req.body);
    await setCalendarSettings(db, {
      icsExport: b.ics_export, importMaxMb: b.import_max_mb, external: b.external, subscriptionsMax: b.subscriptions_max, refreshMinMin: b.refresh_min_min,
      caldavServer: b.caldav_server, imip: b.imip, freeBusy: b.free_busy, bookings: b.bookings,
    });
    req.log.info({ admin: req.auth.userId, change: b }, "admin changed calendar settings");
    return calendarState();
  });

  const inviteRow = (r: typeof authTokens.$inferSelect) => ({ id: r.id, email: r.email, name: r.name, expires_at: r.expiresAt, created_at: r.createdAt });

  app.get("/admin/invites", guard, async () => {
    const rows = await db.select().from(authTokens)
      .where(and(eq(authTokens.kind, "invite"), isNull(authTokens.usedAt), gt(authTokens.expiresAt, sql`now()`)))
      .orderBy(desc(authTokens.createdAt));
    return rows.map(inviteRow);
  });

  // The link is returned to the admin every time; with SMTP it also goes out by email.
  app.post("/admin/invites", guard, async (req, reply) => {
    const b = inviteBody.parse(req.body);
    const email = normalizeEmail(b.email);
    if (!email) throw new ApiError(400, "validation", "invalid email");
    if ((await db.select({ id: users.id }).from(users).where(eq(users.email, email))).length) throw new ApiError(409, "email_taken");
    const link = await createLink(db, { kind: "invite", email, name: b.name, createdBy: req.auth.userId });
    const url = linkUrl(o.config, "invite", link.token);
    let sent = false;
    if (o.mailer.enabled) {
      const [me] = await db.select({ name: users.displayName }).from(users).where(eq(users.id, req.auth.userId));
      const m = linkMail(o.config, "invite", url, { inviter: me?.name });
      sent = await o.mailer.send(email, m.subject, m.text).then(() => true, (e) => { req.log.warn({ err: (e as Error).message }, "invite mail not sent"); return false; });
    }
    req.log.info({ admin: req.auth.userId, invite: link.id }, "admin invited user");
    return reply.code(201).send({ id: link.id, email, name: b.name ?? null, url, expires_at: link.expiresAt, sent });
  });

  app.delete("/admin/invites/:inviteId", guard, async (req, reply) => {
    const { inviteId } = z.object({ inviteId: z.string().uuid() }).parse(req.params);
    const rows = await db.update(authTokens).set({ usedAt: new Date() })
      .where(and(eq(authTokens.id, inviteId), eq(authTokens.kind, "invite"), isNull(authTokens.usedAt))).returning({ id: authTokens.id });
    if (!rows.length) throw new ApiError(404, "not_found");
    return reply.code(204).send();
  });

  // Without SMTP the admin hands this link over; it is valid for 24 hours and replaces any older one.
  app.post("/admin/users/:userId/reset-link", guard, async (req) => {
    const { userId } = z.object({ userId: z.string().uuid() }).parse(req.params);
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    if (!u) throw new ApiError(404, "not_found");
    if (!u.email) throw new ApiError(409, "no_email");
    const link = await createLink(db, { kind: "reset", userId, createdBy: req.auth.userId });
    req.log.info({ admin: req.auth.userId, target: userId }, "admin created password reset link");
    return { url: linkUrl(o.config, "reset", link.token), expires_at: link.expiresAt };
  });
}
