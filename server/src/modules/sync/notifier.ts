import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/index.js";
import { calendarMembers, devices, eventAttendees, listMembers, users } from "../../db/schema.js";
import type { PushKind, PushProvider, Pusher } from "../../lib/push/index.js";

type Sub = { deviceId: string; send(seq: number): void; notes?(): void; close(): void };
type Dev = { id: string; provider: PushProvider; token: string };
export type WriteEvent = {
  listIds?: Iterable<string>; calendarIds?: Iterable<string>; users?: string[]; assigned?: { userId: string; listId: string }[]; origin?: string;
};

// generic text only: no task content ever goes through Apple or Google (D-023)
const ASSIGNED = {
  cs: { type: "assigned", title: "Nový úkol", body: "Byl ti přiřazen úkol." },
  en: { type: "assigned", title: "New task", body: "A task was assigned to you." },
} as const;
// D-095: changes and sharing in calendars, also without content
const czCount = (n: number) => (n === 1 ? "se změnila 1 událost" : n < 5 ? `se změnily ${n} události` : `se změnilo ${n} událostí`);
const CALENDAR = {
  changes: (n: number): Record<"cs" | "en", PushKind> => ({
    cs: { type: "calendar", title: "Změny v kalendáři", body: `Ve sdíleném kalendáři ${czCount(n)}.` },
    en: { type: "calendar", title: "Calendar changes", body: n === 1 ? "An event changed in a shared calendar." : `${n} events changed in shared calendars.` },
  }),
  invited: (): Record<"cs" | "en", PushKind> => ({
    cs: { type: "calendar", title: "Pozvánka", body: "Někdo tě zve na událost." },
    en: { type: "calendar", title: "Invitation", body: "You were invited to an event." },
  }),
  shared: (): Record<"cs" | "en", PushKind> => ({
    cs: { type: "calendar", title: "Sdílený kalendář", body: "Někdo s tebou sdílí kalendář." },
    en: { type: "calendar", title: "Shared calendar", body: "A calendar was shared with you." },
  }),
} as const;
// D-108: booking pages, without names or times as well
export type BookingPush = "new" | "request" | "cancelled" | "moved" | "host";
const BOOKING: Record<BookingPush, Record<"cs" | "en", [string, string]>> = {
  new: { cs: ["Nová rezervace", "Někdo si u tebe zarezervoval čas."], en: ["New booking", "Someone booked time with you."] },
  request: { cs: ["Žádost o rezervaci", "Někdo žádá o schůzku, čeká na tvé schválení."], en: ["Booking request", "Someone asks for a meeting and waits for your approval."] },
  cancelled: { cs: ["Rezervace zrušena", "Host zrušil rezervaci."], en: ["Booking cancelled", "A guest cancelled a booking."] },
  moved: { cs: ["Rezervace přesunuta", "Host změnil čas rezervace."], en: ["Booking moved", "A guest changed the time of a booking."] },
  host: { cs: ["Rezervační stránka", "Někdo tě zve jako hostitele schůzek."], en: ["Booking page", "Someone asks you to host meetings."] },
};
const MAX_STREAMS_PER_USER = 10;

/**
 * Tells other devices that something changed: SSE hint to connected ones, silent push (throttled per device)
 * to the rest, and one generic alert to a new assignee. Never carries data, clients always pull (D-014).
 */
export class Notifier {
  private subs = new Map<string, Set<Sub>>(); // by user; tabs of one browser share a deviceId
  private gate = new Map<string, { last: number; timer?: NodeJS.Timeout }>();
  private sockets = new Set<{ deviceId: string; close(): void }>();

  constructor(
    private db: Db, private pusher: Pusher | undefined,
    private opts: { minPushGapMs: number; log: { warn: (o: object, m: string) => void } },
  ) {}

  subscribe(userId: string, sub: Sub) {
    const m = this.subs.get(userId) ?? new Set<Sub>();
    this.subs.set(userId, m);
    while (m.size >= MAX_STREAMS_PER_USER) m.values().next().value!.close(); // also bounds stale streams
    m.add(sub);
    return () => {
      m.delete(sub);
      if (!m.size && this.subs.get(userId) === m) this.subs.delete(userId);
    };
  }

  /** Other long-lived connections of a device (note WebSockets): closed together with its SSE stream. */
  attach(deviceId: string, close: () => void) {
    const s = { deviceId, close };
    this.sockets.add(s);
    return () => { this.sockets.delete(s); };
  }

  closeDevice(deviceId: string) {
    for (const s of this.sockets) if (s.deviceId === deviceId) s.close();
    for (const m of [...this.subs.values()]) for (const s of [...m]) if (s.deviceId === deviceId) s.close();
  }

  /** The notes tree of these users changed. SSE only: no silent push, native clients have no notes yet. */
  notesChanged(userIds: string[]) {
    for (const u of userIds) for (const s of this.subs.get(u) ?? []) s.notes?.();
  }

  close() {
    for (const g of this.gate.values()) clearTimeout(g.timer);
    for (const m of [...this.subs.values()]) for (const s of [...m]) s.close();
  }

  async currentSeq() {
    const r = await this.db.execute(sql`select last_value from change_seq`);
    return Number((r.rows[0] as { last_value: string }).last_value);
  }

  async afterWrite(e: WriteEvent) {
    const lists = [...(e.listIds ?? [])];
    const ids = new Set(e.users ?? []);
    if (lists.length) {
      const rows = await this.db.select({ u: listMembers.userId }).from(listMembers)
        .where(and(inArray(listMembers.listId, lists), isNull(listMembers.deletedAt)));
      for (const r of rows) ids.add(r.u);
    }
    const cals = [...(e.calendarIds ?? [])];
    if (cals.length) {
      const rows = await this.db.select({ u: calendarMembers.userId }).from(calendarMembers)
        .where(and(inArray(calendarMembers.calendarId, cals), isNull(calendarMembers.deletedAt)));
      for (const r of rows) ids.add(r.u);
      // attendees (D-091) are not members, they sync the events they are invited to
      const att = await this.db.select({ u: eventAttendees.userId }).from(eventAttendees)
        .where(and(inArray(eventAttendees.calendarId, cals), isNull(eventAttendees.deletedAt)));
      for (const r of att) ids.add(r.u);
    }
    if (!ids.size) return;

    const seq = await this.currentSeq();
    const connected = new Set<string>();
    // the origin device gets the hint too: another tab of the same browser has not seen the change yet
    for (const u of ids) for (const s of this.subs.get(u) ?? []) { connected.add(s.deviceId); s.send(seq); }
    if (!this.pusher) return;

    const devs = await this.db.select({ id: devices.id, provider: devices.pushProvider, token: devices.pushToken }).from(devices)
      .where(and(inArray(devices.userId, [...ids]), isNull(devices.revokedAt), isNotNull(devices.pushToken)));
    for (const d of devs as Dev[]) if (d.id !== e.origin && !connected.has(d.id)) this.silent(d);
    for (const a of e.assigned ?? []) await this.alert(a.userId, (locale) => ASSIGNED[locale]);
  }

  /** At most one silent push per device per gap; changes during the gap collapse into one trailing push. */
  private silent(d: Dev) {
    const g = this.gate.get(d.id) ?? { last: 0 };
    this.gate.set(d.id, g);
    if (g.timer) return;
    const fire = () => { g.timer = undefined; g.last = Date.now(); void this.deliver(d, { type: "sync" }); };
    const wait = g.last + this.opts.minPushGapMs - Date.now();
    if (wait <= 0) fire(); else g.timer = setTimeout(fire, wait).unref();
  }

  /** Other members' changes in calendars where the user turned notices on (from the calendar-notices job). */
  async calendarChanged(userId: string, count: number) {
    await this.alert(userId, (locale) => CALENDAR.changes(count)[locale], { always: true });
  }

  /** Someone added the user to a calendar: always told (D-095), whatever the notice settings. */
  async calendarShared(userId: string) {
    await this.alert(userId, (locale) => CALENDAR.shared()[locale], { always: true });
  }

  /** Someone invited the user to an event (D-091): always told, like a shared calendar. */
  async calendarInvited(userId: string) {
    await this.alert(userId, (locale) => CALENDAR.invited()[locale], { always: true });
  }

  /** Booking pages (D-108): always told, like an invitation. */
  async booking(userId: string, kind: BookingPush) {
    await this.alert(userId, (locale) => ({ type: "calendar", title: BOOKING[kind][locale][0], body: BOOKING[kind][locale][1] }), { always: true });
  }

  private async alert(userId: string, text: (locale: "cs" | "en") => PushKind, o: { always?: boolean } = {}) {
    if (!this.pusher) return;
    const [u] = await this.db.select({ prefs: users.prefs, status: users.status }).from(users).where(eq(users.id, userId));
    const prefs = (u?.prefs ?? {}) as { notify_assigned?: boolean; locale?: string };
    if (!u || u.status !== "active" || (!o.always && prefs.notify_assigned === false)) return;
    const devs = await this.db.select({ id: devices.id, provider: devices.pushProvider, token: devices.pushToken }).from(devices)
      .where(and(eq(devices.userId, userId), isNull(devices.revokedAt), isNotNull(devices.pushToken)));
    const kind = text(prefs.locale === "en" ? "en" : "cs");
    for (const d of devs as Dev[]) await this.deliver(d, kind);
  }

  private async deliver(d: Dev, kind: PushKind) {
    const r = await this.pusher!.send(d.provider, d.token, kind);
    if (r === "invalid") { // uninstalled or rotated: forget the token (clients re-register on launch)
      await this.db.update(devices).set({ pushProvider: null, pushToken: null })
        .where(and(eq(devices.id, d.id), eq(devices.pushToken, d.token)));
    } else if (r === "error") this.opts.log.warn({ provider: d.provider }, "push delivery failed");
  }
}
