import { api, ApiError } from "./api";
import { viewerTz } from "./calendar";
import { t } from "./i18n.svelte";
import { store } from "./store.svelte";

/** Free time and booking pages (D-097, D-108): the user's settings, meeting types and bookings, all from the REST API. */
export type WeekHours = Partial<Record<"1" | "2" | "3" | "4" | "5" | "6" | "7", [string, string][]>>;
export type Availability = { enabled: boolean; visibility: "nobody" | "instance"; calendar_ids: string[]; hours: WeekHours; timezone: string | null; free_busy_allowed: boolean };
export type Question = { id?: string; label: string; required: boolean; long: boolean };
export type HostsMode = "solo" | "collective" | "round_robin";
export type LocationKind = "none" | "video" | "place" | "phone";
export type TypeInput = {
  title: string; description: string; duration_min: number; calendar_id: string; location_kind: LocationKind; location: string | null;
  hosts_mode: HostsMode; hosts: string[]; hours: WeekHours | null; buffer_min: number; notice_min: number; horizon_days: number;
  max_per_day: number | null; approval: boolean; guest_changes: boolean; change_notice_min: number; questions: Question[]; enabled: boolean;
};
export type Host = { user_id: string; name: string; status: "pending" | "accepted" | "declined"; calendar_id?: string | null };
export type BookingType = Omit<TypeInput, "hosts" | "calendar_id"> & {
  id: string; owner_id: string; owner_name: string; mine: boolean; code: string; url: string; usable: boolean; calendar_id: string | null; hosts: Host[];
};
export type BookingStatus = "pending" | "confirmed" | "declined" | "cancelled";
export type Booking = {
  id: string; type_id: string; type_title: string; host_id: string; event_id: string | null; status: BookingStatus; start: string; end: string;
  guest_name: string; guest_email: string; guest_tz: string; answers: { label: string; answer: string }[]; created_at: string;
};
export type FreeBusy = { user_id: string; known: boolean; busy: { start: string; end: string }[] };

export const DEFAULT_HOURS: WeekHours = { 1: [["09:00", "17:00"]], 2: [["09:00", "17:00"]], 3: [["09:00", "17:00"]], 4: [["09:00", "17:00"]], 5: [["09:00", "17:00"]] };

class Bookings {
  available = $state<boolean | null>(null);
  availability = $state<Availability | null>(null);
  types = $state<BookingType[]>([]);
  pending = $state<Booking[]>([]);
  upcoming = $state<Booking[]>([]);
  loaded = $state(false);
  error = $state<string | null>(null);
  private loading: Promise<void> | null = null;

  /** Types waiting for my consent as a host. */
  invites = $derived(this.types.filter((x) => !x.mine && x.hosts.some((h) => h.user_id === store.me?.id && h.status === "pending")));

  fail(e: unknown) {
    const code = e instanceof ApiError ? e.code : "";
    const msg = (t(`bk_err_${code}` as never) as string | undefined) ?? t("bk_err");
    store.flash(msg);
  }

  /** Everything the pages show; reloaded when they open and after each change. */
  load(): Promise<void> {
    return (this.loading ??= (async () => {
      try {
        const [info, av, types, pending, upcoming] = await Promise.all([
          api<{ available: boolean }>("/booking"), api<Availability>("/calendar/availability"), api<BookingType[]>("/booking/types"),
          api<Booking[]>("/bookings?scope=pending"), api<Booking[]>("/bookings?scope=upcoming"),
        ]);
        this.available = info.available; this.availability = av; this.types = types; this.pending = pending;
        this.upcoming = upcoming.filter((b) => b.status !== "pending");
        this.error = null; this.loaded = true;
      } catch (e) { this.error = e instanceof ApiError ? e.code : "network"; }
    })().finally(() => { this.loading = null; }));
  }

  async saveAvailability(patch: Partial<Availability>) {
    const cur = this.availability;
    if (!cur) return;
    const next = { ...cur, ...patch };
    this.availability = next; // at once, the server answer replaces it
    try {
      this.availability = await api<Availability>("/calendar/availability", {
        method: "PUT", body: { enabled: next.enabled, visibility: next.visibility, calendar_ids: next.calendar_ids, hours: next.hours, timezone: next.timezone ?? viewerTz() },
      });
    } catch (e) { this.availability = cur; this.fail(e); }
  }

  async createType(input: TypeInput): Promise<BookingType | null> {
    try {
      const r = await api<BookingType>("/booking/types", { method: "POST", body: { ...input, timezone: viewerTz() } });
      this.types = [...this.types, r];
      return r;
    } catch (e) { this.fail(e); return null; }
  }
  async patchType(id: string, patch: Partial<TypeInput>): Promise<BookingType | null> {
    try {
      const r = await api<BookingType>(`/booking/types/${id}`, { method: "PATCH", body: patch });
      this.types = this.types.map((x) => (x.id === id ? r : x));
      return r;
    } catch (e) { this.fail(e); return null; }
  }
  async deleteType(id: string) {
    try { await api(`/booking/types/${id}`, { method: "DELETE" }); this.types = this.types.filter((x) => x.id !== id); return true; } catch (e) { this.fail(e); return false; }
  }
  async newCode(id: string) {
    try { const r = await api<BookingType>(`/booking/types/${id}/code`, { method: "POST" }); this.types = this.types.map((x) => (x.id === id ? r : x)); store.flash(t("bk_linkReplaced")); }
    catch (e) { this.fail(e); }
  }
  async answer(id: string, accept: boolean, calendarId?: string) {
    try {
      const r = await api<BookingType>(`/booking/types/${id}/answer`, { method: "POST", body: { accept, ...(accept ? { calendar_id: calendarId } : {}) } });
      this.types = accept ? this.types.map((x) => (x.id === id ? r : x)) : this.types.filter((x) => x.id !== id);
    } catch (e) { this.fail(e); }
  }
  /** The host decides; the event changes come back through sync. */
  async decide(id: string, action: "approve" | "decline" | "propose" | "cancel") {
    try {
      await api(`/bookings/${id}/${action}`, { method: "POST" });
      store.flash(t(`bk_done_${action}`));
      await Promise.all([this.load(), store.sync()]);
      return true;
    } catch (e) { this.fail(e); return false; }
  }
  past() { return api<Booking[]>("/bookings?scope=past"); }
  freeBusy(userIds: string[], from: number, to: number, excludeEventId?: string) {
    return api<{ users: FreeBusy[] }>("/calendar/freebusy", {
      method: "POST", body: { user_ids: userIds, from: new Date(from).toISOString(), to: new Date(to).toISOString(), ...(excludeEventId ? { exclude_event_id: excludeEventId } : {}) },
    });
  }
}

export const bk = new Bookings();

/** The server gives a full link when it knows its public address; without SMTP it gives just the path. */
export const linkOf = (url: string) => new URL(url, location.origin).href;

/** "9:00 – 17:00", or the ranges joined, or "" for a day off. */
export const hoursText = (rs: [string, string][] | undefined) => (rs ?? []).map(([a, b]) => `${a.replace(/^0/, "")} – ${b.replace(/^0/, "")}`).join(", ");
export function durationText(min: number) {
  if (min < 60) return t("bk_min", String(min));
  const h = Math.floor(min / 60), m = min % 60;
  return m ? t("bk_hmin", String(h), String(m)) : t("bk_hoursN", String(h));
}
