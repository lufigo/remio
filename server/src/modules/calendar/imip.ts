import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Db } from "../../db/index.js";
import { calendars, eventGuests, events, imipOutbox, imipSent, users } from "../../db/schema.js";
import { calCore } from "../../lib/cal-core.js";
import { serverHlc } from "../../lib/hlc.js";
import { fromAddress, type Mailer } from "../../lib/mail.js";
import type { Notifier } from "../sync/notifier.js";
import { toIcs } from "./feeds.js";
import { calendarSettings } from "./settings.js";

/**
 * Invitations by e-mail (iMIP, D-107). Guests are `event_guest` rows of a master or single event in a local calendar.
 * Writes never send mail themselves: they put a row in `imip_outbox` (one per guest, a newer change replaces an
 * unsent one), and the `calendar-imip` job sends what has been quiet for a minute. The guest answers on `/i/<token>`.
 */
export const GUESTS_MAX = 50; // per event
export const DAILY_MAX = 100; // e-mails per organizer in 24 hours
const SERVER_DAILY_MAX = 1000; // e-mails of the whole server in 24 hours, so many accounts cannot add up to a spam run
const RECIPIENT_DAILY_MAX = 10; // e-mails to one address in 24 hours, from everyone together
const QUIET_MS = 60_000;
const ATTEMPTS_MAX = 8;
/** Fields whose change is news for a guest; a new title or new notes are not worth an e-mail. */
export const IMIP_COLUMNS = ["start", "startTz", "end", "endTz", "rrule", "rdates", "exdates", "location", "status"];

type State = { mailer: Mailer; key: Buffer; publicUrl: string; from: string };
let state: State | null = null;
/** Called once by the app: the mailer, the key behind guest links and the address they point to. */
export function configureImip(mailer: Mailer, signingKey: string, publicUrl: string, smtpFrom?: string) {
  state = {
    mailer, from: fromAddress(smtpFrom ?? "remio@localhost"), publicUrl: publicUrl.replace(/\/+$/, ""),
    key: createHmac("sha256", signingKey).update("remio-imip-guest-link").digest(),
  };
}
const mailOn = () => !!state?.mailer.enabled && !!state.mailer.invite;
/** The mailer, sender and public address, shared with booking e-mails (D-108); null until the app configured it. */
export const mailState = () => (state && mailOn() ? state : null);

/** Whether e-mail invitations can go out now: SMTP is set up and the admin left them on. */
export async function imipAvailable(db: Pick<Db, "select">) {
  return mailOn() && (await calendarSettings(db)).imip;
}

// ---------- links ----------
const mac = (guestId: string) => createHmac("sha256", state!.key).update(guestId).digest("base64url").slice(0, 32);
export const guestToken = (guestId: string) => `${guestId}.${mac(guestId)}`;
export const guestLink = (guestId: string) => `${state!.publicUrl}/i/${guestToken(guestId)}`;
/** The guest behind a link, or null; the comparison takes the same time whatever the input. */
export function guestOfToken(token: string): string | null {
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([\w-]{32})$/.exec(token);
  if (!m || !state) return null;
  const a = Buffer.from(m[2]!), b = Buffer.from(mac(m[1]!));
  return a.length === b.length && timingSafeEqual(a, b) ? m[1]! : null;
}

// ---------- the outbox ----------
/** Queues a message for the guests the condition picks (live ones, unless `withGone`), replacing anything unsent. */
async function enqueue(tx: any, method: "REQUEST" | "CANCEL", where: ReturnType<typeof sql>, withGone = false) {
  await tx.execute(sql`insert into imip_outbox (guest_id, method, organizer_id, due_at)
    select g.id, ${method},
      -- the one who invited; a cancellation for an account that is gone or blocked goes out in the owner's name
      case when (select status from users where id = g.invited_by) = 'active' then g.invited_by
        else (select owner_id from calendars where id = g.calendar_id) end,
      date_trunc('milliseconds', now() + ${`${QUIET_MS} milliseconds`}::interval) from event_guests g
    where ${where} ${withGone ? sql`` : sql`and g.deleted_at is null`}
    ${method === "CANCEL" ? sql`and g.response <> 'declined'`
      // invitations and updates only in the name of the one who invited, never on someone else's behalf
      : sql`and (select status from users where id = g.invited_by) = 'active'`}
    on conflict (guest_id) do update set method = excluded.method, due_at = excluded.due_at, attempts = 0`);
}

/**
 * What a guest should hear about a change of an event: an update (REQUEST), a cancellation (CANCEL) or nothing.
 * `existing` is the row before, `set` the columns written; a new or deleted occurrence changes the series.
 */
export function imipChange(existing: Record<string, any> | undefined, set: Record<string, any>, isOverride: boolean): "REQUEST" | "CANCEL" | null {
  if (!existing) return isOverride ? "REQUEST" : null; // a new master has no guests yet
  if ("deletedAt" in set) return set.deletedAt && !isOverride ? "CANCEL" : "REQUEST";
  if (!isOverride && set.status === "cancelled" && existing.status !== "cancelled") return "CANCEL";
  const differs = (c: string) => c in set && JSON.stringify(set[c] ?? null) !== JSON.stringify(existing[c] ?? null);
  return IMIP_COLUMNS.some(differs) ? "REQUEST" : null;
}

/** A guest was added or came back: their invitation, as the event is now. */
export const queueInvite = (tx: any, guestId: string) => enqueue(tx, "REQUEST", sql`g.id = ${guestId}`);
/** A guest was removed: they learn the event is off for them. */
export const queueRemoved = (tx: any, guestId: string) => enqueue(tx, "CANCEL", sql`g.id = ${guestId}`, true);

/**
 * The event (a master, or the master of a changed occurrence) changed in a way guests should hear of: an update with
 * a higher SEQUENCE, or a cancellation when it went to the trash. Nothing happens to an event without guests.
 */
export async function queueEventChange(tx: any, masterId: string, method: "REQUEST" | "CANCEL") {
  const has = sql`exists (select 1 from event_guests where event_id = ${masterId} and deleted_at is null)`;
  const r = await tx.execute(sql`update events set imip_sequence = imip_sequence + 1 where id = ${masterId} and ${has}`);
  if (!r.rowCount) return;
  await enqueue(tx, method, sql`g.event_id = ${masterId}`);
}

/** A whole calendar went to the trash or came back: its guests hear about every event they are invited to. */
export async function queueCalendarChange(tx: any, calendarId: string, method: "REQUEST" | "CANCEL") {
  await tx.execute(sql`update events set imip_sequence = imip_sequence + 1 where calendar_id = ${calendarId}
    and id in (select event_id from event_guests where calendar_id = ${calendarId} and deleted_at is null)`);
  await enqueue(tx, method, sql`g.calendar_id = ${calendarId}`);
}

/** How many invitation e-mails the organizer has sent in the last day or still has waiting. */
export async function mailsOf(tx: any, organizerId: string): Promise<number> {
  const [r] = (await tx.execute(sql`select
    (select count(*) from imip_sent where organizer_id = ${organizerId} and sent_at > now() - interval '1 day')
    + (select count(*) from imip_outbox where organizer_id = ${organizerId}) as n`)).rows;
  return Number(r.n);
}

// ---------- the message ----------
export type Locale = "cs" | "en";
const T = {
  cs: {
    invite: "Pozvánka", update: "Změna", cancel: "Zrušeno", untitled: "Bez názvu",
    invites: (o: string) => `${o} vás zve na událost.`, updated: (o: string) => `${o} změnil(a) událost, na kterou vás pozval(a).`,
    cancelled: "Událost byla zrušena.", removed: (o: string) => `${o} vás z události odebral(a).`,
    when: "Kdy", where: "Kde", repeats: "opakuje se", answer: "Odpověď:", accept: "Přijmout", maybe: "Možná", decline: "Odmítnout",
    personal: "Odkazy jsou určené jen vám, nepřeposílejte je.",
    sentBy: (who: string, url: string) => `Odesláno serverem remio ${url} za uživatele ${who}.`,
  },
  en: {
    invite: "Invitation", update: "Updated", cancel: "Cancelled", untitled: "Untitled",
    invites: (o: string) => `${o} invites you to an event.`, updated: (o: string) => `${o} changed an event you are invited to.`,
    cancelled: "The event was cancelled.", removed: (o: string) => `${o} removed you from the event.`,
    when: "When", where: "Where", repeats: "repeats", answer: "Your answer:", accept: "Accept", maybe: "Maybe", decline: "Decline",
    personal: "These links are only for you, please do not forward them.",
    sentBy: (who: string, url: string) => `Sent by the remio server ${url} for ${who}.`,
  },
} as const;

type EventRow = typeof events.$inferSelect;

/** A date or local time of the event as people read it, in its own zone. */
export function whenText(e: Pick<EventRow, "start" | "end" | "startTz" | "rrule">, locale: Locale) {
  const lang = locale === "cs" ? "cs-CZ" : "en-GB";
  const allDay = e.start.length === 10;
  const at = (v: string) => {
    const [d, t = "00:00:00"] = v.split("T");
    const [y, mo, da] = d!.split("-").map(Number);
    const [h, mi] = t.split(":").map(Number);
    return new Date(Date.UTC(y!, mo! - 1, da!, h ?? 0, mi ?? 0));
  };
  const day = new Intl.DateTimeFormat(lang, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const time = new Intl.DateTimeFormat(lang, { timeZone: "UTC", hour: "2-digit", minute: "2-digit" });
  const s = at(e.start), en = at(e.end);
  let out: string;
  if (allDay) {
    const last = new Date(en.getTime() - 86_400_000); // DTEND of an all-day event is the day after
    out = last > s ? `${day.format(s)} – ${day.format(last)}` : day.format(s);
  } else {
    const sameDay = e.start.slice(0, 10) === e.end.slice(0, 10);
    out = sameDay ? `${day.format(s)}, ${time.format(s)}–${time.format(en)}` : `${day.format(s)} ${time.format(s)} – ${day.format(en)} ${time.format(en)}`;
    if (e.startTz) out += ` (${e.startTz})`;
  }
  return e.rrule ? `${out}, ${T[locale].repeats}` : out;
}

const fold = (line: string) => {
  // lines of at most 75 octets, continued with a space, never splitting a character
  const out: string[] = [];
  let cur = "", n = 0;
  for (const ch of line) {
    const len = Buffer.byteLength(ch);
    if (n + len > (out.length ? 74 : 75)) { out.push(cur); cur = ""; n = 0; }
    cur += ch; n += len;
  }
  out.push(cur);
  return out.join("\r\n ");
};
const param = (v: string) => `"${v.replace(/["\u0000-\u001f\u007f]/g, "").slice(0, 200)}"`;
const PARTSTAT = { needs_action: "NEEDS-ACTION", accepted: "ACCEPTED", tentative: "TENTATIVE", declined: "DECLINED" } as const;

type Guest = typeof eventGuests.$inferSelect;
type Organizer = { name: string; email: string | null; locale: Locale };

/** The .ics of the message: the event as it is, with the organizer and only this guest among the attendees. */
export async function imipIcs(method: "REQUEST" | "CANCEL", rows: EventRow[], guest: Guest, org: Organizer, sequence: number, now: Date) {
  const master = rows.find((r) => !r.seriesId)!;
  const list = [master, ...rows.filter((r) => r.seriesId === master.id && !r.deletedAt)];
  const evs = list.map((r) => {
    const e: any = toIcs(r, r === master ? undefined : master, { busy: false, busyTitle: "", alarms: [] });
    e.sequence = sequence;
    if (method === "CANCEL") e.status = "cancelled";
    return e; // the original VEVENT of an import (raw_ical) never goes out: it may name other people
  });
  const ics: string = await calCore.icsWrite({ now: now.toISOString().replace(/\.\d{3}Z$/, "Z"), events: evs, object: true });
  const orgMail = org.email ?? state?.from ?? "remio@localhost";
  const people = [
    fold(`ORGANIZER;CN=${param(org.name)}:mailto:${orgMail}`),
    fold(`ATTENDEE;CN=${param(guest.name || guest.email)};ROLE=REQ-PARTICIPANT;PARTSTAT=${PARTSTAT[guest.response]};RSVP=FALSE:mailto:${guest.email}`),
  ].join("\r\n");
  return ics
    .replace("VERSION:2.0\r\n", `VERSION:2.0\r\nMETHOD:${method}\r\n`)
    .replace(/BEGIN:VEVENT\r\n/g, `BEGIN:VEVENT\r\n${people}\r\n`);
}

/** Subject and text of the e-mail in the organizer's language. */
export function imipText(kind: "invite" | "update" | "cancel" | "removed", e: EventRow, guest: Guest, org: Organizer) {
  const t = T[org.locale];
  const title = e.title.trim() || t.untitled;
  const lead = kind === "invite" ? t.invites(org.name) : kind === "update" ? t.updated(org.name) : kind === "removed" ? t.removed(org.name) : t.cancelled;
  const lines = [lead, "", title, `${t.when}: ${whenText(e, org.locale)}`];
  const sender = org.email ? `${org.name} <${org.email}>` : org.name;
  if (e.location) lines.push(`${t.where}: ${e.location}`);
  if (kind === "invite" || kind === "update") {
    const link = guestLink(guest.id);
    lines.push("", t.answer, `${t.accept}: ${link}?r=accepted`, `${t.maybe}: ${link}?r=tentative`, `${t.decline}: ${link}?r=declined`, "", t.personal);
  }
  // who is behind the e-mail: the name alone is free text, the server's address and the verified e-mail are not
  lines.push("", "--", t.sentBy(sender, state?.publicUrl ?? ""));
  const head = kind === "invite" ? t.invite : kind === "update" ? t.update : t.cancel;
  return { subject: `${head}: ${title}`.slice(0, 250), text: lines.join("\n") };
}

// ---------- sending ----------
export const localeOf = (prefs: unknown): Locale => ((prefs as { locale?: string } | null)?.locale === "en" ? "en" : "cs");

/** Sends what is due. Each message is its own small step, so one bad address or a slow server holds up nothing else. */
export async function sendImipDue(db: Db, log?: { warn: (o: object, m: string) => void }, now = new Date()) {
  if (!state || !mailOn()) return;
  // organizers over their daily limit wait without taking the places of others
  const full = sql`select organizer_id from imip_sent where sent_at > now() - interval '1 day' group by organizer_id having count(*) >= ${DAILY_MAX}`;
  const due = await db.select().from(imipOutbox)
    .where(and(lte(imipOutbox.dueAt, now), sql`${imipOutbox.organizerId} not in (${full})`))
    .orderBy(asc(imipOutbox.dueAt)).limit(50);
  for (const job of due) {
    try { await sendOne(db, job, now); } catch (err) {
      const attempts = job.attempts + 1;
      // SMTP messages often name the recipient: only the codes go to the log
      const e = err as { code?: string; responseCode?: number };
      log?.warn({ guest: job.guestId, attempts, code: e.code, smtp: e.responseCode }, "invitation e-mail failed");
      if (attempts >= ATTEMPTS_MAX) await db.delete(imipOutbox).where(eq(imipOutbox.guestId, job.guestId));
      else await db.update(imipOutbox).set({ attempts, dueAt: new Date(now.getTime() + Math.min(2 ** attempts, 360) * 60_000) })
        .where(and(eq(imipOutbox.guestId, job.guestId), eq(imipOutbox.dueAt, job.dueAt)));
    }
  }
}

async function sendOne(db: Db, job: typeof imipOutbox.$inferSelect, now: Date) {
  const drop = () => db.delete(imipOutbox).where(and(eq(imipOutbox.guestId, job.guestId), eq(imipOutbox.dueAt, job.dueAt)));
  if (!(await calendarSettings(db)).imip) return; // switched off: the queue waits, nothing is lost
  const [guest] = await db.select().from(eventGuests).where(eq(eventGuests.id, job.guestId));
  if (!guest) return drop();
  const rows = await db.select().from(events).where(or(eq(events.id, guest.eventId), eq(events.seriesId, guest.eventId)));
  const master = rows.find((r) => r.id === guest.eventId);
  const [u] = await db.select({ name: users.displayName, email: users.email, verified: users.emailVerifiedAt, prefs: users.prefs, status: users.status })
    .from(users).where(eq(users.id, job.organizerId));
  if (!master || !u || u.status !== "active") return drop();
  const [cal] = await db.select({ deletedAt: calendars.deletedAt }).from(calendars).where(eq(calendars.id, guest.calendarId));
  // a request to a guest who is gone, for an event in the trash or one that is over has nothing left to say
  const eventLive = !master.deletedAt && !!cal && !cal.deletedAt;
  const over = !!master.endUtc && master.endUtc.getTime() < now.getTime();
  if (job.method === "REQUEST" && (guest.deletedAt || !eventLive || over)) return drop();
  if (job.method === "CANCEL" && over) return drop();
  const [n] = (await db.execute(sql`select
    count(*) filter (where organizer_id = ${job.organizerId})::int as org,
    count(*) filter (where recipient = ${guest.email})::int as rcpt,
    count(*)::int as all
    from imip_sent where sent_at > now() - interval '1 day'`)).rows as { org: number; rcpt: number; all: number }[];
  if (n!.org >= DAILY_MAX || n!.rcpt >= RECIPIENT_DAILY_MAX || n!.all >= SERVER_DAILY_MAX) {
    // over a daily limit: try again in an hour
    await db.update(imipOutbox).set({ dueAt: new Date(now.getTime() + 3600_000) }).where(eq(imipOutbox.guestId, job.guestId));
    return;
  }
  // the organizer's address goes out (Reply-To, ORGANIZER) only when it is known to be theirs
  const email = u.verified ? u.email : null;
  const org: Organizer = { name: (u.name || "remio").slice(0, 100), email, locale: localeOf(u.prefs) };
  const kind = job.method === "CANCEL" ? (guest.deletedAt && eventLive ? "removed" : "cancel")
    : master.imipSequence > 0 && (await sentBefore(db, guest.id)) ? "update" : "invite";
  const sequence = master.imipSequence + (kind === "removed" ? 1 : 0);
  const ics = await imipIcs(job.method, rows, guest, org, sequence, now);
  const { subject, text } = imipText(kind, master, guest, org);
  // counted before it goes: a timeout after the server took the message must not give free retries
  await db.insert(imipSent).values({ organizerId: job.organizerId, sentAt: now, recipient: guest.email });
  // the name is the organizer's own text: "(remio)" says the mail comes from the server, not from them
  await state!.mailer.invite!({ to: guest.email, subject, text, fromName: `${org.name} (remio)`, replyTo: email ?? undefined, ics: { method: job.method, content: ics } });
  await db.transaction(async (tx) => {
    await tx.delete(imipOutbox).where(and(eq(imipOutbox.guestId, job.guestId), eq(imipOutbox.dueAt, job.dueAt)));
    // remember that this guest has had the invitation, so the next one reads as a change
    await tx.execute(sql`update event_guests set hlc = hlc || jsonb_build_object('mailed', ${now.toISOString()}::text) where id = ${guest.id}`);
  });
}
const sentBefore = async (db: Db, guestId: string) =>
  !!((await db.execute(sql`select 1 from event_guests where id = ${guestId} and hlc ? 'mailed'`)).rows.length);

// ---------- the guest's page ----------
const PAGE = {
  cs: {
    title: "Pozvánka", by: "Pořádá", you: "Pro", answer: "Vaše odpověď", none: "Zatím jste neodpověděli.", choose: "Vyberte odpověď:",
    confirm: (r: string) => `Potvrďte odpověď „${r}“ tlačítkem níže.`, saved: "Odpověď je uložená. Můžete ji kdykoli změnit.",
    accepted: "Přijmout", tentative: "Možná", declined: "Odmítnout",
    is: { accepted: "Přijato", tentative: "Možná", declined: "Odmítnuto", needs_action: "Bez odpovědi" },
    gone: "Tato pozvánka už neplatí. Událost mohla být zrušena, skončila, nebo vás organizátor odebral.", cancelled: "Událost byla zrušena.",
  },
  en: {
    title: "Invitation", by: "Organizer", you: "For", answer: "Your answer", none: "You have not answered yet.", choose: "Choose your answer:",
    confirm: (r: string) => `Confirm “${r}” with the button below.`, saved: "Your answer is saved. You can change it at any time.",
    accepted: "Accept", tentative: "Maybe", declined: "Decline",
    is: { accepted: "Accepted", tentative: "Maybe", declined: "Declined", needs_action: "No answer" },
    gone: "This invitation is no longer valid. The event may have been cancelled or be over, or the organizer removed you.", cancelled: "The event was cancelled.",
  },
} as const;
const RESPONSES = ["accepted", "tentative", "declined"] as const;
type Response = (typeof RESPONSES)[number];
export const h = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(reply: FastifyReply, status: number, locale: Locale, body: string) {
  return reply.code(status)
    .header("content-type", "text/html; charset=utf-8")
    .header("cache-control", "no-store")
    .header("referrer-policy", "no-referrer")
    .header("x-robots-tag", "noindex, nofollow")
    .header("x-frame-options", "DENY")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
    .send(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>remio – ${h(PAGE[locale].title)}</title><style>
:root{color-scheme:light dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5}
body{margin:0;padding:2rem 1rem;background:Canvas;color:CanvasText}main{max-width:32rem;margin:0 auto}
h1{font-size:1.5rem;margin:.25rem 0 1rem}dl{display:grid;grid-template-columns:auto 1fr;gap:.25rem 1rem;margin:0 0 1.5rem}
dt{opacity:.7}dd{margin:0;overflow-wrap:anywhere}.k{font-size:.85rem;opacity:.7;text-transform:uppercase;letter-spacing:.04em}
form{display:flex;flex-wrap:wrap;gap:.5rem}button{font:inherit;padding:.6rem 1.1rem;border-radius:.5rem;border:1px solid color-mix(in srgb,CanvasText 30%,transparent);background:Canvas;color:CanvasText;cursor:pointer}
button[aria-pressed=true]{background:#2b6cb0;border-color:#2b6cb0;color:#fff}.note{padding:.75rem 1rem;border-radius:.5rem;background:color-mix(in srgb,CanvasText 7%,transparent);margin:0 0 1rem}
</style></head><body><main>${body}</main></body></html>`);
}

/** The guest's page: what the event is, the current answer, and buttons that write a new one (GET never writes). */
export function imipRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier }) {
  const { db } = o;
  const load = async (token: string) => {
    const id = guestOfToken(token);
    if (!id) return null;
    const [g] = await db.select().from(eventGuests).where(and(eq(eventGuests.id, id), isNull(eventGuests.deletedAt)));
    if (!g) return null;
    const [e] = await db.select().from(events).where(eq(events.id, g.eventId));
    const [cal] = await db.select({ deletedAt: calendars.deletedAt }).from(calendars).where(eq(calendars.id, g.calendarId));
    if (!cal || cal.deletedAt) return null;
    const [u] = await db.select({ name: users.displayName, prefs: users.prefs, status: users.status }).from(users).where(eq(users.id, g.invitedBy));
    // a blocked account's invitations stop answering (a deleted one's stay with the calendar's new owner)
    if (!e || !u || u.status === "blocked") return null;
    const locale = localeOf(u.prefs);
    // the link lasts while the guest is invited and the event (or its series) has not ended
    const over = !!e.endUtc && e.endUtc.getTime() < Date.now();
    return { g, e, organizer: u.name || "remio", locale, gone: !!e.deletedAt || over || e.status === "cancelled" };
  };

  const render = (reply: FastifyReply, x: NonNullable<Awaited<ReturnType<typeof load>>>, note: string, pressed?: Response) => {
    const t = PAGE[x.locale];
    const title = x.e.title.trim() || T[x.locale].untitled;
    const rows = [[T[x.locale].when, whenText(x.e, x.locale)], ...(x.e.location ? [[T[x.locale].where, x.e.location]] : []), [t.by, x.organizer], [t.you, x.g.name ? `${x.g.name} <${x.g.email}>` : x.g.email]];
    const current = x.g.response;
    const buttons = RESPONSES.map((r) => `<button name="response" value="${r}" aria-pressed="${pressed ? r === pressed : r === current}">${h(t[r])}</button>`).join("");
    return page(reply, 200, x.locale, `<p class="k">remio · ${h(t.title)}</p><h1>${h(title)}</h1>
<dl>${rows.map(([k, v]) => `<dt>${h(k!)}</dt><dd>${h(v!)}</dd>`).join("")}<dt>${h(t.answer)}</dt><dd>${h(t.is[current])}</dd></dl>
${note ? `<p class="note">${h(note)}</p>` : ""}<form method="post">${buttons}</form>`);
  };
  const gone = (reply: FastifyReply, locale: Locale = "cs", cancelled = false) =>
    page(reply, 410, locale, `<p class="k">remio</p><h1>${h(PAGE[locale].title)}</h1><p>${h(cancelled ? PAGE[locale].cancelled : PAGE[locale].gone)}</p>`);

  app.register(async (scope) => {
    // the form posts urlencoded; parsed here only, a single field
    scope.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 1024 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(body as string)));
    });
    const limit = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

    scope.get("/i/:token", limit, async (req, reply) => {
      const x = await load((req.params as { token: string }).token);
      if (!x) return gone(reply);
      if (x.gone) return gone(reply, x.locale, !!x.e.deletedAt || x.e.status === "cancelled");
      const r = (req.query as { r?: string }).r as Response | undefined;
      const t = PAGE[x.locale];
      // the link from the e-mail only marks the choice: a preview of the link in a mail app must not answer
      if (r && RESPONSES.includes(r)) return render(reply, x, t.confirm(t[r]), r);
      return render(reply, x, x.g.response === "needs_action" ? t.choose : "");
    });

    scope.post("/i/:token", limit, async (req, reply) => {
      const x = await load((req.params as { token: string }).token);
      if (!x) return gone(reply);
      if (x.gone) return gone(reply, x.locale, !!x.e.deletedAt || x.e.status === "cancelled");
      const r = (req.body as { response?: string } | undefined)?.response as Response | undefined;
      if (!r || !RESPONSES.includes(r)) return render(reply, x, PAGE[x.locale].choose);
      if (r !== x.g.response) {
        await db.transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(2)`); // assigns a seq like every sync write
          await tx.update(eventGuests).set({
            response: r, updatedAt: new Date(), seq: sql`nextval('change_seq')`,
            hlc: sql`${eventGuests.hlc} || ${JSON.stringify({ response: serverHlc() })}::jsonb`,
          }).where(and(eq(eventGuests.id, x.g.id), isNull(eventGuests.deletedAt),
            // the event may have gone, been cancelled or ended since the page was loaded
            sql`exists (select 1 from events e join calendars c on c.id = e.calendar_id where e.id = ${eventGuests.eventId}
              and e.deleted_at is null and c.deleted_at is null and e.status <> 'cancelled' and (e.end_utc is null or e.end_utc > now()))`));
        });
        void o.notifier.afterWrite({ calendarIds: [x.g.calendarId] }).catch((err) => req.log.warn({ err: err.message }, "notify failed"));
      }
      return render(reply, { ...x, g: { ...x.g, response: r } }, PAGE[x.locale].saved);
    });
  });
}

/** For clients (D-107): whether e-mail invitations can be sent, the limits, and how many of today's are used. */
export function imipApiRoutes(app: FastifyInstance, o: { db: Db; authenticate: any }) {
  app.get("/calendar/invitations", { preHandler: o.authenticate }, async (req: any) => ({
    enabled: await imipAvailable(o.db), guests_max: GUESTS_MAX, daily_max: DAILY_MAX,
    used_today: await mailsOf(o.db, req.auth.userId),
  }));
}
