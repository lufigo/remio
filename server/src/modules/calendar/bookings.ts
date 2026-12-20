import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import {
  bookingHosts, bookingMails, bookings, bookingTypes, calendarMembers, calendars, eventAttendees, eventGuests, events, imipSent, users,
  type BookingQuestion, type WeekHours,
} from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { serverHlc } from "../../lib/hlc.js";
import type { Notifier, BookingPush } from "../sync/notifier.js";
import {
  addDays, availabilityOf, busyOf, DEFAULT_HOURS, localOf, overlaps, validTz, weekday, weekHoursSchema, zonedToUtc, type Interval,
} from "./availability.js";
import { imipIcs, localeOf, mailState, type Locale } from "./imip.js";
import { calendarSettings } from "./settings.js";

/**
 * Booking pages (D-097, D-108). A meeting type has a random code behind /b/<code>. A booking is its own record with
 * its own states and e-mails; its event in the host's calendar blocks the time (tentative while it waits for
 * approval). Guests are outside remio: they reach their booking through a signed link from the e-mail.
 */
export const TYPES_MAX = 50; // per owner
export const HOSTS_MAX = 20;
const PENDING_MAX = 20; // requests of one type waiting for approval
const ACTIVE_PER_GUEST = 3; // upcoming bookings of one address in one type
// a public page takes any address without checking it: these cap what one person with many addresses can fill
export const NEW_PER_TYPE_DAILY = 50; // bookings made on one page in 24 hours
export const RESCHEDULES_MAX = 3; // moves of one booking by its guest
const DAILY_MAX = 100, RECIPIENT_DAILY_MAX = 10, SERVER_DAILY_MAX = 1000; // shared with invitations, see imip.ts
const ATTEMPTS_MAX = 8;

type TypeRow = typeof bookingTypes.$inferSelect;
type BookingRow = typeof bookings.$inferSelect;
type EventRow = typeof events.$inferSelect;

// ---------- links ----------
let key: Buffer | null = null;
export function configureBookings(signingKey: string) {
  key = createHmac("sha256", signingKey).update("remio-booking-link").digest();
}
const mac = (id: string) => createHmac("sha256", key!).update(id).digest("base64url").slice(0, 32);
export const bookingToken = (id: string) => `${id}.${mac(id)}`;
export function bookingOfToken(token: string): string | null {
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([\w-]{32})$/.exec(token);
  if (!m || !key) return null;
  const a = Buffer.from(m[2]!), b = Buffer.from(mac(m[1]!));
  return a.length === b.length && timingSafeEqual(a, b) ? m[1]! : null;
}
// no look-alike characters, so a code read aloud or retyped still works; 10 of 56 ≈ 58 bits
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
export function newCode() {
  let out = "";
  while (out.length < 10) for (const b of randomBytes(16)) if (b < ALPHABET.length * 4 && out.length < 10) out += ALPHABET[b % ALPHABET.length];
  return out;
}
export const CODE_RE = /^[A-Za-z0-9]{10}$/;

/** Booking pages work only with SMTP (every booking sends e-mail) and while the admin leaves them on. */
export async function bookingsAvailable(db: Pick<Db, "select">) {
  return !!mailState() && (await calendarSettings(db)).bookings;
}

// ---------- context ----------
export type Host = { userId: string; calendarId: string; name: string };
export type Ctx = { t: TypeRow; tz: string; hours: WeekHours; hosts: Host[]; ownerName: string; locale: Locale; ownerEmail: string | null };

/** Whether the user may put events into the calendar: a live local one they own or write to. */
async function writableCalendar(db: Pick<Db, "select">, userId: string, calendarId: string | null) {
  if (!calendarId) return false;
  const [r] = await db.select({ role: calendarMembers.role, kind: calendars.kind }).from(calendarMembers)
    .innerJoin(calendars, eq(calendars.id, calendarMembers.calendarId))
    .where(and(eq(calendarMembers.calendarId, calendarId), eq(calendarMembers.userId, userId), isNull(calendarMembers.deletedAt), isNull(calendars.deletedAt)));
  return !!r && (r.role === "owner" || r.role === "write") && r.kind === "local";
}

/** Everything a page or a booking needs about a type, or null when it cannot take bookings now. */
export async function contextOf(db: Pick<Db, "select">, t: TypeRow): Promise<Ctx | null> {
  if (t.deletedAt) return null;
  const [owner] = await db.select({ name: users.displayName, status: users.status, prefs: users.prefs, email: users.email, verified: users.emailVerifiedAt })
    .from(users).where(eq(users.id, t.ownerId));
  if (owner?.status !== "active" || !(await writableCalendar(db, t.ownerId, t.calendarId))) return null;
  const a = await availabilityOf(db, t.ownerId);
  const hosts: Host[] = [{ userId: t.ownerId, calendarId: t.calendarId, name: owner.name || "remio" }];
  if (t.hostsMode !== "solo") {
    const rows = await db.select({ userId: bookingHosts.userId, calendarId: bookingHosts.calendarId, name: users.displayName }).from(bookingHosts)
      .innerJoin(users, eq(users.id, bookingHosts.userId))
      .where(and(eq(bookingHosts.typeId, t.id), eq(bookingHosts.status, "accepted"), eq(users.status, "active"), ne(bookingHosts.userId, t.ownerId)))
      .orderBy(asc(bookingHosts.userId));
    for (const r of rows) if (await writableCalendar(db, r.userId, r.calendarId)) hosts.push({ userId: r.userId, calendarId: r.calendarId!, name: r.name || "remio" });
  }
  return {
    t, tz: a?.timezone ?? "UTC", hours: t.hours ?? a?.hours ?? DEFAULT_HOURS, hosts, ownerName: owner.name || "remio",
    locale: localeOf(owner.prefs), ownerEmail: owner.verified ? owner.email : null,
  };
}

// ---------- free slots ----------
export type Slot = { start: number; hostId: string };
const LIVE = ["pending", "confirmed"] as const;

/**
 * Free starts per day (YYYY-MM-DD in the owner's zone) from `fromDay` to `toDay`: inside the working hours, after the
 * notice and before the horizon, with the buffer free around, under the day's maximum. Collective needs every host
 * free; round robin picks the free host with the fewest recent bookings. `ignore` is a booking being moved.
 */
export async function slotsOf(db: Pick<Db, "select">, ctx: Ctx, fromDay: string, toDay: string, now: number, ignore?: BookingRow): Promise<Map<string, Slot[]>> {
  const { t, tz, hours } = ctx;
  const dur = t.durationMin * 60_000, buf = t.bufferMin * 60_000, step = dur + buf;
  const from = zonedToUtc(fromDay, "00:00", tz) - buf, to = zonedToUtc(addDays(toDay, 1), "00:00", tz) + buf;
  const busy = new Map<string, Interval[]>();
  for (const h of ctx.hosts) busy.set(h.userId, await busyOf(db, h.userId, from, to, { excludeEventId: ignore?.eventId }));

  const taken = await db.select({ id: bookings.id, s: bookings.startUtc }).from(bookings).leftJoin(events, eq(events.id, bookings.eventId))
    .where(and(eq(bookings.typeId, t.id), inArray(bookings.status, LIVE), isNull(events.deletedAt),
      gte(bookings.startUtc, new Date(from - 86_400_000)), lt(bookings.startUtc, new Date(to + 86_400_000))));
  const perDay = new Map<string, number>();
  for (const b of taken) if (b.id !== ignore?.id) { const d = localOf(b.s.getTime(), tz).day; perDay.set(d, (perDay.get(d) ?? 0) + 1); }

  const recent = new Map<string, number>();
  if (t.hostsMode === "round_robin") {
    const rows = await db.select({ host: bookings.hostId, n: sql<number>`count(*)::int` }).from(bookings)
      .where(and(eq(bookings.typeId, t.id), inArray(bookings.status, LIVE), gt(bookings.createdAt, new Date(now - 30 * 86_400_000))))
      .groupBy(bookings.hostId);
    for (const r of rows) recent.set(r.host, r.n);
  }

  const minStart = now + t.noticeMin * 60_000, maxStart = now + t.horizonDays * 86_400_000;
  const out = new Map<string, Slot[]>();
  for (let day = fromDay; day <= toDay; day = addDays(day, 1)) {
    const list: Slot[] = [];
    out.set(day, list);
    if (t.maxPerDay && (perDay.get(day) ?? 0) >= t.maxPerDay) continue;
    for (const [a, b] of hours[String(weekday(day))] ?? []) {
      const ws = zonedToUtc(day, a, tz);
      const we = b === "24:00" ? zonedToUtc(addDays(day, 1), "00:00", tz) : zonedToUtc(day, b, tz);
      for (let s = ws; s + dur <= we; s += step) {
        if (s < minStart || s > maxStart) continue;
        const free = ctx.hosts.filter((h) => !overlaps(busy.get(h.userId)!, s - buf, s + dur + buf));
        if (t.hostsMode === "collective" ? free.length !== ctx.hosts.length : !free.length) continue;
        const host = t.hostsMode === "round_robin"
          ? free.sort((x, y) => (recent.get(x.userId) ?? 0) - (recent.get(y.userId) ?? 0) || (x.userId < y.userId ? -1 : 1))[0]!
          : ctx.hosts[0]!;
        list.push({ start: s, hostId: host.userId });
      }
    }
  }
  return out;
}

// ---------- writing ----------
const L = {
  cs: { via: "Rezervace přes rezervační stránku remio.", email: "E-mail" },
  en: { via: "Booked on a remio booking page.", email: "E-mail" },
} as const;
const hlcOf = (names: string[]) => { const s = serverHlc(); return Object.fromEntries(names.map((n) => [n, s])); };
const httpsUrl = (v: string | null) => { try { return v && new URL(v).protocol === "https:" ? v : null; } catch { return null; } };

async function insertEvent(tx: any, ctx: Ctx, host: Host, eventId: string, start: number, g: GuestInput, status: "tentative" | "confirmed") {
  const { t, tz } = ctx;
  const end = start + t.durationMin * 60_000;
  const lines = [L[ctx.locale].via, `${L[ctx.locale].email}: ${g.email}`, ...g.answers.map((a) => `${a.label}: ${a.answer}`)];
  const video = t.locationKind === "video";
  await tx.insert(events).values({
    id: eventId, calendarId: host.calendarId, uid: `${eventId}@remio`, createdBy: host.userId,
    title: `${t.title}: ${g.name}`.slice(0, 1000), notes: lines.join("\n").slice(0, 20000),
    location: video ? null : t.location, conferenceUrl: video ? httpsUrl(t.location) : null,
    start: localOf(start, tz).iso, startTz: tz, end: localOf(end, tz).iso, endTz: tz, status,
    startUtc: new Date(start), endUtc: new Date(end),
    hlc: hlcOf(["uid", "title", "notes", "location", "conference_url", "start", "start_tz", "end", "end_tz", "status"]),
  });
}

/** The guest becomes an event guest once the booking is confirmed, so later changes of the event reach them (D-107). */
async function addGuest(tx: any, calendarId: string, eventId: string, hostId: string, b: { guestName: string; guestEmail: string }) {
  const now = new Date().toISOString();
  await tx.insert(eventGuests).values({
    id: randomUUID(), calendarId, eventId, email: b.guestEmail, name: b.guestName, response: "accepted", invitedBy: hostId,
    // `mailed`: the booking e-mail was their invitation, so the next iMIP message reads as a change
    hlc: { ...hlcOf(["event_id", "email", "name", "response", "invited_by"]), mailed: now },
  });
}

async function trashEvent(tx: any, eventId: string | null) {
  if (!eventId) return;
  await tx.update(events).set({ deletedAt: new Date(), deletedHlc: serverHlc(), updatedAt: new Date(), seq: sql`nextval('change_seq')` })
    .where(and(eq(events.id, eventId), isNull(events.deletedAt)));
}

const mail = (tx: any, bookingId: string, kind: (typeof bookingMails.$inferInsert)["kind"]) => tx.insert(bookingMails).values({ bookingId, kind });

export type GuestInput = { name: string; email: string; tz: string; answers: { label: string; answer: string }[]; locale: Locale };
/** What a write changed, for the notifier: calendars to sync and hosts to tell. */
export type Effect = { calendarIds: string[]; push: { userId: string; kind: BookingPush }[] };
type Result<T> = ({ ok: true } & T) | { ok: false; error: "taken" | "unavailable" | "limit" | "too_late" };

/** A guest books a free slot. Rechecked under the write lock, so two guests never get the same time. */
export async function createBooking(db: Db, t: TypeRow, start: number, g: GuestInput, now = Date.now()): Promise<Result<{ id: string; effect: Effect }>> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(2)`); // assigns seq like every sync write
    const ctx = await contextOf(tx, t);
    if (!ctx || !t.enabled) return { ok: false, error: "unavailable" } as const;
    const [n] = await tx.select({
      pending: sql<number>`count(*) filter (where ${bookings.status} = 'pending')::int`,
      mine: sql<number>`count(*) filter (where ${bookings.guestEmail} = ${g.email} and ${bookings.startUtc} > now())::int`,
    }).from(bookings).leftJoin(events, eq(events.id, bookings.eventId))
      .where(and(eq(bookings.typeId, t.id), inArray(bookings.status, LIVE), isNull(events.deletedAt)));
    if ((t.approval && n!.pending >= PENDING_MAX) || n!.mine >= ACTIVE_PER_GUEST) return { ok: false, error: "limit" } as const;
    // every state counts here: cancelling and booking again must not reset it
    const [d] = await tx.select({ n: sql<number>`count(*)::int` }).from(bookings)
      .where(and(eq(bookings.typeId, t.id), gt(bookings.createdAt, new Date(now - 86_400_000))));
    if (d!.n >= NEW_PER_TYPE_DAILY) return { ok: false, error: "limit" } as const;
    const day = localOf(start, ctx.tz).day;
    const slot = (await slotsOf(tx, ctx, day, day, now)).get(day)?.find((s) => s.start === start);
    if (!slot) return { ok: false, error: "taken" } as const;
    const host = ctx.hosts.find((h) => h.userId === slot.hostId)!;
    const id = randomUUID(), eventId = randomUUID();
    await insertEvent(tx, ctx, host, eventId, start, g, t.approval ? "tentative" : "confirmed");
    if (t.hostsMode === "collective") {
      for (const o of ctx.hosts.filter((x) => x.userId !== host.userId)) {
        await tx.insert(eventAttendees).values({
          id: randomUUID(), calendarId: host.calendarId, eventId, userId: o.userId, response: "accepted", displayCalendarId: o.calendarId,
          invitedBy: host.userId, hlc: hlcOf(["event_id", "user_id", "response", "display_calendar_id", "invited_by"]),
        });
      }
    }
    if (!t.approval) await addGuest(tx, host.calendarId, eventId, host.userId, { guestName: g.name, guestEmail: g.email });
    await tx.insert(bookings).values({
      id, typeId: t.id, hostId: host.userId, eventId, status: t.approval ? "pending" : "confirmed",
      startUtc: new Date(start), endUtc: new Date(start + t.durationMin * 60_000),
      guestName: g.name, guestEmail: g.email, guestTz: g.tz, locale: g.locale, answers: g.answers, decidedAt: t.approval ? null : new Date(now),
    });
    await mail(tx, id, t.approval ? "requested" : "confirmed");
    const told = t.hostsMode === "collective" ? ctx.hosts : [host];
    return {
      ok: true, id,
      effect: { calendarIds: [host.calendarId], push: told.map((h) => ({ userId: h.userId, kind: t.approval ? "request" : "new" } as const)) },
    } as const;
  });
}

/** The state people see: a booking whose event is gone (a host deleted it in a calendar) is cancelled. */
export const effective = (b: Pick<BookingRow, "status">, ev: Pick<EventRow, "deletedAt"> | undefined) =>
  (b.status === "pending" || b.status === "confirmed") && (!ev || ev.deletedAt) ? "cancelled" : b.status;

/** The booking's time: the event's when a host moved it, the booked one otherwise. */
export const timesOf = (b: BookingRow, ev: EventRow | undefined) =>
  ev && !ev.deletedAt && ev.endUtc ? { start: ev.startUtc.getTime(), end: ev.endUtc.getTime() } : { start: b.startUtc.getTime(), end: b.endUtc.getTime() };

async function load(tx: any, id: string) {
  const [b] = await tx.select().from(bookings).where(eq(bookings.id, id)) as BookingRow[];
  if (!b) return null;
  const [t] = await tx.select().from(bookingTypes).where(eq(bookingTypes.id, b.typeId)) as TypeRow[];
  const [ev] = b.eventId ? await tx.select().from(events).where(eq(events.id, b.eventId)) as EventRow[] : [];
  return { b, t: t!, ev };
}

/** A host approves, declines (optionally asking for another time) or cancels a booking. */
export async function decide(db: Db, id: string, actor: string, action: "approve" | "decline" | "propose" | "cancel"): Promise<Effect> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(2)`);
    const x = await load(tx, id);
    if (!x || (x.t.ownerId !== actor && x.b.hostId !== actor)) throw new ApiError(404, "not_found");
    const { b, ev } = x;
    const state = effective(b, ev);
    const effect: Effect = { calendarIds: ev ? [ev.calendarId] : [], push: [] };
    if (action === "approve") {
      if (state !== "pending") throw new ApiError(409, "not_pending");
      await tx.update(events).set({
        status: "confirmed", updatedAt: new Date(), seq: sql`nextval('change_seq')`,
        hlc: sql`${events.hlc} || ${JSON.stringify(hlcOf(["status"]))}::jsonb`,
      }).where(eq(events.id, ev!.id));
      await addGuest(tx, ev!.calendarId, ev!.id, b.hostId, b);
      await tx.update(bookings).set({ status: "confirmed", decidedAt: new Date() }).where(eq(bookings.id, id));
      await mail(tx, id, "confirmed");
    } else if (action === "decline" || action === "propose") {
      if (state !== "pending") throw new ApiError(409, "not_pending");
      await trashEvent(tx, b.eventId);
      await tx.update(bookings).set({ status: "declined", decidedAt: new Date() }).where(eq(bookings.id, id));
      await mail(tx, id, action === "propose" ? "proposed" : "declined");
    } else {
      if (b.status !== "pending" && b.status !== "confirmed") throw new ApiError(409, "not_active");
      // an event a host already deleted told the guest itself (iMIP, D-107): no second e-mail
      const live = !!ev && !ev.deletedAt;
      await trashEvent(tx, b.eventId);
      await tx.update(bookings).set({ status: "cancelled", cancelledBy: "host", decidedAt: new Date() }).where(eq(bookings.id, id));
      if (live) await mail(tx, id, "cancelled");
    }
    return effect;
  });
}

/** Whether the guest may still change the booking: allowed by the type and early enough before it starts. */
export function guestMayChange(t: TypeRow, b: BookingRow, ev: EventRow | undefined, now = Date.now()) {
  const state = effective(b, ev);
  return t.guestChanges && !t.deletedAt && (state === "pending" || state === "confirmed") && timesOf(b, ev).start - t.changeNoticeMin * 60_000 > now;
}

/** The guest cancels on their page. */
export async function guestCancel(db: Db, id: string, now = Date.now()): Promise<Result<{ effect: Effect }>> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(2)`);
    const x = await load(tx, id);
    if (!x) return { ok: false, error: "unavailable" } as const;
    if (!guestMayChange(x.t, x.b, x.ev, now)) return { ok: false, error: "too_late" } as const;
    await trashEvent(tx, x.b.eventId);
    await tx.update(bookings).set({ status: "cancelled", cancelledBy: "guest", decidedAt: new Date(now) }).where(eq(bookings.id, id));
    if (x.b.status === "confirmed") await mail(tx, id, "cancelled"); // their calendar app should drop it too
    return { ok: true, effect: { calendarIds: [x.ev!.calendarId], push: [{ userId: x.b.hostId, kind: "cancelled" }] } } as const;
  });
}

/** The guest moves the booking to another free slot of the same host (or all hosts, for collective). */
export async function guestReschedule(db: Db, id: string, start: number, now = Date.now()): Promise<Result<{ effect: Effect }>> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(2)`);
    const x = await load(tx, id);
    if (!x) return { ok: false, error: "unavailable" } as const;
    const { b, t, ev } = x;
    if (!guestMayChange(t, b, ev, now)) return { ok: false, error: "too_late" } as const;
    if (b.reschedules >= RESCHEDULES_MAX) return { ok: false, error: "limit" } as const;
    const ctx = await contextOf(tx, t);
    if (!ctx || !t.enabled) return { ok: false, error: "unavailable" } as const;
    if (t.hostsMode === "round_robin") ctx.hosts = ctx.hosts.filter((h) => h.userId === b.hostId);
    if (!ctx.hosts.length) return { ok: false, error: "unavailable" } as const;
    const day = localOf(start, ctx.tz).day;
    if (!(await slotsOf(tx, ctx, day, day, now, b)).get(day)?.some((s) => s.start === start)) return { ok: false, error: "taken" } as const;
    const end = start + t.durationMin * 60_000;
    // the event keeps its zone; the new wall-clock times are written in it
    const tz = ev!.startTz ?? ctx.tz;
    await tx.update(events).set({
      start: localOf(start, tz).iso, end: localOf(end, tz).iso, startUtc: new Date(start), endUtc: new Date(end),
      imipSequence: sql`${events.imipSequence} + 1`, updatedAt: new Date(), seq: sql`nextval('change_seq')`,
      hlc: sql`${events.hlc} || ${JSON.stringify(hlcOf(["start", "end"]))}::jsonb`,
    }).where(eq(events.id, ev!.id));
    await tx.update(bookings).set({ startUtc: new Date(start), endUtc: new Date(end), reschedules: sql`${bookings.reschedules} + 1` }).where(eq(bookings.id, id));
    await mail(tx, id, "rescheduled");
    const told = t.hostsMode === "collective" ? ctx.hosts.map((h) => h.userId) : [b.hostId];
    return { ok: true, effect: { calendarIds: [ev!.calendarId], push: told.map((u) => ({ userId: u, kind: "moved" } as const)) } } as const;
  });
}

// ---------- e-mails to the guest ----------
const M = {
  cs: {
    requested: ["Žádost o schůzku", (h: string) => `${h} vaši žádost potvrdí e-mailem. Do té doby je čas pro vás blokovaný.`],
    confirmed: ["Potvrzeno", (h: string) => `Schůzka s ${h} je domluvená.`],
    declined: ["Žádost nebyla přijata", (h: string) => `${h} vaši žádost nepřijal(a).`],
    proposed: ["Vyberte prosím jiný čas", (h: string) => `${h} vás prosí o výběr jiného času.`],
    cancelled: ["Zrušeno", (h: string) => `Schůzka s ${h} je zrušená.`],
    rescheduled: ["Nový čas", (h: string) => `Schůzka s ${h} má nový čas.`],
    when: "Kdy", where: "Kde", video: "Videohovor", change: "Změnit nebo zrušit", again: "Jiný čas vyberete tady",
    personal: "Odkaz je určený jen vám, nepřeposílejte ho.",
    sentBy: (who: string, url: string) => `Odesláno serverem remio ${url} za uživatele ${who}.`,
  },
  en: {
    requested: ["Meeting request", (h: string) => `${h} will confirm your request by e-mail. Until then the time is held for you.`],
    confirmed: ["Confirmed", (h: string) => `Your meeting with ${h} is booked.`],
    declined: ["Request declined", (h: string) => `${h} declined your request.`],
    proposed: ["Please choose another time", (h: string) => `${h} asks you to choose another time.`],
    cancelled: ["Cancelled", (h: string) => `Your meeting with ${h} is cancelled.`],
    rescheduled: ["New time", (h: string) => `Your meeting with ${h} has a new time.`],
    when: "When", where: "Where", video: "Video call", change: "Change or cancel", again: "Choose another time here",
    personal: "This link is only for you, please do not forward it.",
    sentBy: (who: string, url: string) => `Sent by the remio server ${url} for ${who}.`,
  },
} as const;

/** A time range in the guest's zone, as people read it. */
export function rangeText(start: number, end: number, tz: string, locale: Locale) {
  const lang = locale === "cs" ? "cs-CZ" : "en-GB";
  const day = new Intl.DateTimeFormat(lang, { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const time = new Intl.DateTimeFormat(lang, { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  return `${day.format(start)}, ${time.format(start)}–${time.format(end)} (${tz})`;
}

/** Sends the booking e-mails that are due, within the same daily limits as invitations. */
export async function sendBookingMailsDue(db: Db, log?: { warn: (o: object, m: string) => void }, now = new Date()) {
  const st = mailState();
  if (!st || !key || !(await calendarSettings(db)).bookings) return;
  const due = await db.select().from(bookingMails).where(lte(bookingMails.dueAt, now)).orderBy(asc(bookingMails.id)).limit(50);
  for (const job of due) {
    try {
      const sent = await sendOne(db, job, now);
      if (sent !== "later") await db.delete(bookingMails).where(eq(bookingMails.id, job.id));
    } catch (err) {
      const attempts = job.attempts + 1;
      const e = err as { code?: string; responseCode?: number };
      log?.warn({ booking: job.bookingId, attempts, code: e.code, smtp: e.responseCode }, "booking e-mail failed");
      if (attempts >= ATTEMPTS_MAX) await db.delete(bookingMails).where(eq(bookingMails.id, job.id));
      else await db.update(bookingMails).set({ attempts, dueAt: new Date(now.getTime() + Math.min(2 ** attempts, 360) * 60_000) }).where(eq(bookingMails.id, job.id));
    }
  }
}

async function sendOne(db: Db, job: typeof bookingMails.$inferSelect, now: Date): Promise<"sent" | "dropped" | "later"> {
  const st = mailState()!;
  const x = await load(db, job.bookingId);
  if (!x) return "dropped";
  const { b, t, ev } = x;
  const [host] = await db.select({ name: users.displayName, email: users.email, verified: users.emailVerifiedAt, status: users.status })
    .from(users).where(eq(users.id, b.hostId));
  if (host?.status !== "active") return "dropped";
  const [n] = (await db.execute(sql`select
    count(*) filter (where organizer_id = ${b.hostId})::int as org,
    count(*) filter (where recipient = ${b.guestEmail})::int as rcpt,
    count(*)::int as all
    from imip_sent where sent_at > now() - interval '1 day'`)).rows as { org: number; rcpt: number; all: number }[];
  if (n!.org >= DAILY_MAX || n!.rcpt >= RECIPIENT_DAILY_MAX || n!.all >= SERVER_DAILY_MAX) {
    await db.update(bookingMails).set({ dueAt: new Date(now.getTime() + 3600_000) }).where(eq(bookingMails.id, job.id));
    return "later";
  }
  const m = M[b.locale];
  const name = (host.name || "remio").slice(0, 100);
  const email = host.verified ? host.email : null;
  const { start, end } = timesOf(b, ev);
  const [subject, lead] = m[job.kind];
  const lines = [lead(name), "", t.title, `${m.when}: ${rangeText(start, end, b.guestTz, b.locale)}`];
  if (t.locationKind === "video") lines.push(`${m.where}: ${ev?.conferenceUrl ?? m.video}`);
  else if (t.location) lines.push(`${m.where}: ${t.location}`);
  if ((job.kind === "requested" || job.kind === "confirmed" || job.kind === "rescheduled") && t.guestChanges) {
    lines.push("", `${m.change}: ${st.publicUrl}/bm/${bookingToken(b.id)}`, m.personal);
  }
  if ((job.kind === "declined" || job.kind === "proposed") && t.enabled && !t.deletedAt) lines.push("", `${m.again}: ${st.publicUrl}/b/${t.code}`);
  lines.push("", "--", m.sentBy(email ? `${name} <${email}>` : name, st.publicUrl));

  // the .ics puts the meeting into the guest's own calendar, and takes it out again
  let ics: { method: "REQUEST" | "CANCEL"; content: string } | undefined;
  const withIcs = job.kind === "confirmed" || job.kind === "rescheduled" ? b.status === "confirmed" : job.kind === "cancelled";
  if (ev && withIcs) {
    const method = job.kind === "cancelled" ? "CANCEL" : "REQUEST";
    const guest = { id: b.id, name: b.guestName, email: b.guestEmail, response: "accepted" } as any;
    ics = { method, content: await imipIcs(method, [ev], guest, { name, email, locale: b.locale }, ev.imipSequence, now) };
  }
  await db.insert(imipSent).values({ organizerId: b.hostId, sentAt: now, recipient: b.guestEmail });
  await st.mailer.invite!({ to: b.guestEmail, subject: `${subject}: ${t.title}`.slice(0, 250), text: lines.join("\n"), fromName: `${name} (remio)`, replyTo: email ?? undefined, ics });
  return "sent";
}

// ---------- API for hosts ----------
const question = z.object({
  id: z.string().regex(/^[a-z0-9]{1,12}$/).optional(), label: z.string().trim().min(1).max(200),
  required: z.boolean().default(false), long: z.boolean().default(false),
});
const fields = {
  title: z.string().trim().min(1).max(200), description: z.string().trim().max(2000),
  duration_min: z.number().int().min(5).max(480), calendar_id: z.string().uuid(),
  location_kind: z.enum(["none", "video", "place", "phone"]), location: z.string().trim().max(500).nullable(),
  hosts_mode: z.enum(["solo", "collective", "round_robin"]), hosts: z.array(z.string().uuid()).max(HOSTS_MAX),
  hours: weekHoursSchema.nullable(), buffer_min: z.number().int().min(0).max(240), notice_min: z.number().int().min(0).max(30 * 1440),
  horizon_days: z.number().int().min(1).max(365), max_per_day: z.number().int().min(1).max(50).nullable(),
  approval: z.boolean(), guest_changes: z.boolean(), change_notice_min: z.number().int().min(0).max(7 * 1440),
  questions: z.array(question).max(10), enabled: z.boolean(),
};
const createBody = z.object(fields).partial().required({ title: true, duration_min: true, calendar_id: true })
  .extend({ timezone: z.string().refine(validTz).optional() }).strict();
const patchBody = z.object(fields).partial().strict();

const COLS: Record<string, keyof TypeRow> = {
  title: "title", description: "description", duration_min: "durationMin", calendar_id: "calendarId", location_kind: "locationKind",
  location: "location", hosts_mode: "hostsMode", hours: "hours", buffer_min: "bufferMin", notice_min: "noticeMin", horizon_days: "horizonDays",
  max_per_day: "maxPerDay", approval: "approval", guest_changes: "guestChanges", change_notice_min: "changeNoticeMin", questions: "questions", enabled: "enabled",
};
const withIds = (qs: z.infer<typeof question>[]): BookingQuestion[] =>
  qs.map((q) => ({ id: q.id ?? randomBytes(6).toString("hex"), label: q.label, required: q.required, long: q.long }));

export function bookingRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; authenticate: any }) {
  const { db } = o;
  const pre = { preHandler: o.authenticate };
  const params = z.object({ id: z.string().uuid() });
  const after = (req: any, e: Effect) => {
    void o.notifier.afterWrite({ calendarIds: e.calendarIds, origin: req.auth.deviceId }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
    for (const p of e.push) if (p.userId !== req.auth.userId) void o.notifier.booking(p.userId, p.kind).catch(() => {});
  };
  const linkOf = (code: string) => `${mailState()?.publicUrl ?? ""}/b/${code}`;

  const view = async (t: TypeRow, me: string) => {
    const hosts = await db.select({ user_id: bookingHosts.userId, name: users.displayName, status: bookingHosts.status, calendar_id: bookingHosts.calendarId })
      .from(bookingHosts).innerJoin(users, eq(users.id, bookingHosts.userId)).where(eq(bookingHosts.typeId, t.id));
    const [owner] = await db.select({ name: users.displayName }).from(users).where(eq(users.id, t.ownerId));
    const mine = t.ownerId === me;
    return {
      id: t.id, owner_id: t.ownerId, owner_name: owner?.name ?? "", mine, code: t.code, url: linkOf(t.code),
      title: t.title, description: t.description, duration_min: t.durationMin, calendar_id: mine ? t.calendarId : null,
      location_kind: t.locationKind, location: t.location, hosts_mode: t.hostsMode, hours: t.hours, buffer_min: t.bufferMin,
      notice_min: t.noticeMin, horizon_days: t.horizonDays, max_per_day: t.maxPerDay, approval: t.approval, guest_changes: t.guestChanges,
      change_notice_min: t.changeNoticeMin, questions: t.questions, enabled: t.enabled,
      hosts: hosts.map((h) => ({ user_id: h.user_id, name: h.name, status: h.status, ...(h.user_id === me ? { calendar_id: h.calendar_id } : {}) })),
      usable: !!(await contextOf(db, t)),
    };
  };
  const owned = async (id: string, me: string) => {
    const [t] = await db.select().from(bookingTypes).where(and(eq(bookingTypes.id, id), isNull(bookingTypes.deletedAt)));
    if (!t || t.ownerId !== me) throw new ApiError(404, "not_found");
    return t;
  };
  /** Invites new hosts (active remio users), drops the ones no longer listed; the owner is never a row. */
  const setHosts = async (t: TypeRow, ids: string[]) => {
    const want = [...new Set(ids)].filter((id) => id !== t.ownerId);
    const active = want.length ? (await db.select({ id: users.id }).from(users).where(and(inArray(users.id, want), eq(users.status, "active")))).map((r) => r.id) : [];
    const have = (await db.select({ id: bookingHosts.userId }).from(bookingHosts).where(eq(bookingHosts.typeId, t.id))).map((r) => r.id);
    const gone = have.filter((id) => !active.includes(id));
    if (gone.length) await db.delete(bookingHosts).where(and(eq(bookingHosts.typeId, t.id), inArray(bookingHosts.userId, gone)));
    const added = active.filter((id) => !have.includes(id));
    if (added.length) await db.insert(bookingHosts).values(added.map((userId) => ({ typeId: t.id, userId })));
    return added;
  };

  app.get("/booking", pre, async () => ({ available: await bookingsAvailable(db), types_max: TYPES_MAX, hosts_max: HOSTS_MAX }));

  app.get("/booking/types", pre, async (req: any) => {
    const me = req.auth.userId as string;
    const hosted = db.select({ id: bookingHosts.typeId }).from(bookingHosts).where(and(eq(bookingHosts.userId, me), ne(bookingHosts.status, "declined")));
    const rows = await db.select().from(bookingTypes)
      .where(and(isNull(bookingTypes.deletedAt), or(eq(bookingTypes.ownerId, me), inArray(bookingTypes.id, hosted))))
      .orderBy(asc(bookingTypes.createdAt));
    return Promise.all(rows.map((t) => view(t, me)));
  });

  app.post("/booking/types", pre, async (req: any, reply) => {
    const b = createBody.parse(req.body);
    const me = req.auth.userId as string;
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(bookingTypes).where(and(eq(bookingTypes.ownerId, me), isNull(bookingTypes.deletedAt))) as [{ n: number }];
    if (n >= TYPES_MAX) throw new ApiError(409, "too_many");
    if (!(await writableCalendar(db, me, b.calendar_id))) throw new ApiError(400, "bad_calendar");
    // the page needs a zone to offer times in: the owner's free-time settings, made now if there are none
    if (!(await availabilityOf(db, me))) {
      if (!b.timezone) throw new ApiError(400, "timezone_required");
      await db.execute(sql`insert into availability (user_id, hours, timezone) values (${me}, ${JSON.stringify(DEFAULT_HOURS)}::jsonb, ${b.timezone}) on conflict do nothing`);
    }
    const id = randomUUID();
    const row: Record<string, unknown> = { id, ownerId: me, code: newCode() };
    for (const [k, col] of Object.entries(COLS)) if ((b as any)[k] !== undefined) row[col] = k === "questions" ? withIds((b as any)[k]) : (b as any)[k];
    await db.insert(bookingTypes).values(row as any);
    const [t] = await db.select().from(bookingTypes).where(eq(bookingTypes.id, id));
    const added = t!.hostsMode === "solo" ? [] : await setHosts(t!, b.hosts ?? []);
    for (const u of added) void o.notifier.booking(u, "host").catch(() => {});
    return reply.code(201).send(await view(t!, me));
  });

  app.patch("/booking/types/:id", pre, async (req: any) => {
    const { id } = params.parse(req.params);
    const b = patchBody.parse(req.body);
    const me = req.auth.userId as string;
    const t = await owned(id, me);
    if (b.calendar_id && !(await writableCalendar(db, me, b.calendar_id))) throw new ApiError(400, "bad_calendar");
    const set: Record<string, unknown> = { updatedAt: new Date() };
    for (const [k, col] of Object.entries(COLS)) if ((b as any)[k] !== undefined) set[col] = k === "questions" ? withIds((b as any)[k]) : (b as any)[k];
    await db.update(bookingTypes).set(set as any).where(eq(bookingTypes.id, id));
    const [t2] = await db.select().from(bookingTypes).where(eq(bookingTypes.id, id));
    if (b.hosts !== undefined || (b.hosts_mode === "solo" && t.hostsMode !== "solo")) {
      const added = await setHosts(t2!, t2!.hostsMode === "solo" ? [] : b.hosts ?? (await db.select({ id: bookingHosts.userId }).from(bookingHosts).where(eq(bookingHosts.typeId, id))).map((r) => r.id));
      for (const u of added) void o.notifier.booking(u, "host").catch(() => {});
    }
    return view(t2!, me);
  });

  /** The page stops at once; bookings already made stay in calendars and keep their guest links. */
  app.delete("/booking/types/:id", pre, async (req: any, reply) => {
    const { id } = params.parse(req.params);
    await owned(id, req.auth.userId);
    await db.update(bookingTypes).set({ deletedAt: new Date(), enabled: false }).where(eq(bookingTypes.id, id));
    return reply.code(204).send();
  });

  /** A new code: the old link stops working, bookings made through it stay (D-108). */
  app.post("/booking/types/:id/code", pre, async (req: any) => {
    const { id } = params.parse(req.params);
    const me = req.auth.userId as string;
    await owned(id, me);
    await db.update(bookingTypes).set({ code: newCode(), updatedAt: new Date() }).where(eq(bookingTypes.id, id));
    const [t] = await db.select().from(bookingTypes).where(eq(bookingTypes.id, id));
    return view(t!, me);
  });

  /** An invited host agrees (with the calendar for their bookings) or declines; agreeing again later is allowed. */
  app.post("/booking/types/:id/answer", pre, async (req: any) => {
    const { id } = params.parse(req.params);
    const b = z.object({ accept: z.boolean(), calendar_id: z.string().uuid().optional() }).strict().parse(req.body);
    const me = req.auth.userId as string;
    const [h] = await db.select().from(bookingHosts).innerJoin(bookingTypes, eq(bookingTypes.id, bookingHosts.typeId))
      .where(and(eq(bookingHosts.typeId, id), eq(bookingHosts.userId, me), isNull(bookingTypes.deletedAt)));
    if (!h) throw new ApiError(404, "not_found");
    if (b.accept && !(await writableCalendar(db, me, b.calendar_id ?? null))) throw new ApiError(400, "bad_calendar");
    await db.update(bookingHosts).set({ status: b.accept ? "accepted" : "declined", calendarId: b.accept ? b.calendar_id! : null })
      .where(and(eq(bookingHosts.typeId, id), eq(bookingHosts.userId, me)));
    const [t] = await db.select().from(bookingTypes).where(eq(bookingTypes.id, id));
    return view(t!, me);
  });

  /** Bookings of the user's types and the ones they host: waiting ones, upcoming, or recent past. */
  app.get("/bookings", pre, async (req: any) => {
    const { scope } = z.object({ scope: z.enum(["pending", "upcoming", "past"]).default("upcoming") }).parse(req.query);
    const me = req.auth.userId as string;
    const hosted = db.select({ id: bookingHosts.typeId }).from(bookingHosts).where(and(eq(bookingHosts.userId, me), eq(bookingHosts.status, "accepted")));
    const mineTypes = db.select({ id: bookingTypes.id }).from(bookingTypes).where(eq(bookingTypes.ownerId, me));
    const now = new Date();
    const rows = await db.select({ b: bookings, t: { title: bookingTypes.title }, ev: events }).from(bookings)
      .innerJoin(bookingTypes, eq(bookingTypes.id, bookings.typeId)).leftJoin(events, eq(events.id, bookings.eventId))
      .where(and(
        or(eq(bookings.hostId, me), inArray(bookings.typeId, mineTypes), inArray(bookings.typeId, hosted)),
        scope === "past" ? lt(bookings.endUtc, now) : gte(bookings.endUtc, now),
        scope === "pending" ? eq(bookings.status, "pending") : undefined,
        scope === "past" ? gt(bookings.endUtc, new Date(now.getTime() - 90 * 86_400_000)) : undefined,
      ))
      .orderBy(scope === "past" ? desc(bookings.startUtc) : asc(bookings.startUtc)).limit(200);
    return rows
      .map(({ b, t, ev }) => ({ b, t, ev: ev ?? undefined, status: effective(b, ev ?? undefined) }))
      .filter((r) => scope !== "pending" || r.status === "pending")
      .map(({ b, t, ev, status }) => {
        const { start, end } = timesOf(b, ev);
        return {
          id: b.id, type_id: b.typeId, type_title: t.title, host_id: b.hostId, event_id: b.eventId, status,
          start: new Date(start).toISOString(), end: new Date(end).toISOString(),
          guest_name: b.guestName, guest_email: b.guestEmail, guest_tz: b.guestTz, answers: b.answers, created_at: b.createdAt,
        };
      });
  });

  for (const action of ["approve", "decline", "propose", "cancel"] as const) {
    app.post(`/bookings/:id/${action}`, pre, async (req: any, reply) => {
      const { id } = params.parse(req.params);
      after(req, await decide(db, id, req.auth.userId, action));
      return reply.code(204).send();
    });
  }
}
