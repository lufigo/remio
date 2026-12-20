import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Db } from "../../db/index.js";
import { bookings, bookingTypes, events, users } from "../../db/schema.js";
import type { Notifier } from "../sync/notifier.js";
import { addDays, localOf, validTz } from "./availability.js";
import {
  bookingOfToken, bookingsAvailable, bookingToken, CODE_RE, contextOf, createBooking, effective, guestCancel, guestMayChange, guestReschedule,
  RESCHEDULES_MAX, slotsOf, timesOf, type Ctx, type Effect,
} from "./bookings.js";
import { h, mailState, type Locale } from "./imip.js";

/**
 * The public booking page (D-108) at /b/<code> and the guest's own booking at /bm/<token>. Plain HTML forms, no
 * script: a choice is a link, a booking is a POST. Times are shown in the guest's zone, which they can change.
 */
const P = {
  cs: {
    choose: "Vyberte den a čas", min: "minut", confirmBy: (n: string) => `Rezervaci potvrdí ${n}`, inTz: "Časy v pásmu", change: "Změnit",
    prev: "Předchozí měsíc", next: "Další měsíc", noDay: "V tento den nejsou volné časy.", noMonth: "Tento měsíc nejsou volné časy.",
    nextFree: "Další volný termín", name: "Jméno", email: "E-mail", emailHint: "Pošleme sem potvrzení a odkaz pro změnu.", optional: "nepovinné",
    request: "Odeslat žádost", book: "Rezervovat", changeTime: "Změnit", approval: (n: string) => `${n} žádost potvrdí. Do té doby je čas pro vás blokovaný.`,
    taken: "Tento čas mezitím někdo obsadil. Vyberte prosím jiný.", limit: "Teď nejde rezervovat další schůzku. Zkuste to prosím později.",
    invalid: "Vyplňte prosím jméno, platný e-mail a povinné otázky.",
    unavailable: "Tato rezervační stránka není dostupná. Odkaz mohl být vyměněn nebo stránka vypnuta.",
    footer: "Rezervační stránka remio · bez reklam a sledování", video: "Videohovor, odkaz přijde e-mailem", phone: "Telefonát", lang: "English",
    sent: "Žádost je odeslaná", sentLead: (n: string) => `${n} ji potvrdí a pošle vám e-mail s pozvánkou do kalendáře. Do té doby je čas blokovaný pro vás.`,
    booked: "Rezervace je potvrzená", bookedLead: "Potvrzení s pozvánkou do kalendáře jsme poslali e-mailem.", waiting: "čeká na potvrzení",
    cancelled: "Rezervace je zrušená", declined: "Žádost nebyla přijata", moved: "Čas je změněný", again: "Vybrat jiný čas",
    reschedule: "Přeplánovat", cancel: "Zrušit rezervaci…", cancelAsk: "Opravdu zrušit rezervaci? Hostitel dostane zprávu.", cancelYes: "Zrušit rezervaci", keep: "Ponechat",
    changeNote: (hrs: number) => `Stejné odkazy najdete v e-mailu. Změnit nebo zrušit jde nejpozději ${hrs} h předem.`,
    tooLate: "Rezervaci už tady změnit nejde. Napište prosím hostiteli.", pickNew: "Vyberte nový čas", moveTo: "Přesunout sem",
    trap: "Toto pole nevyplňujte", movedEnough: "Rezervaci už nejde znovu přesunout. Můžete ji zrušit nebo napsat hostiteli.",
  },
  en: {
    choose: "Choose a day and time", min: "minutes", confirmBy: (n: string) => `${n} confirms the booking`, inTz: "Times in", change: "Change",
    prev: "Previous month", next: "Next month", noDay: "No free times on this day.", noMonth: "No free times this month.",
    nextFree: "Next free time", name: "Name", email: "E-mail", emailHint: "We send the confirmation and a link to change it here.", optional: "optional",
    request: "Send request", book: "Book", changeTime: "Change", approval: (n: string) => `${n} confirms the request. Until then the time is held for you.`,
    taken: "Someone took this time in the meantime. Please choose another.", limit: "No more meetings can be booked now. Please try again later.",
    invalid: "Please fill in your name, a valid e-mail and the required questions.",
    unavailable: "This booking page is not available. The link may have been replaced or the page turned off.",
    footer: "remio booking page · no ads, no tracking", video: "Video call, the link comes by e-mail", phone: "Phone call", lang: "Čeština",
    sent: "Request sent", sentLead: (n: string) => `${n} confirms it and sends you an e-mail with a calendar invitation. Until then the time is held for you.`,
    booked: "Booking confirmed", bookedLead: "We sent the confirmation with a calendar invitation by e-mail.", waiting: "waiting for confirmation",
    cancelled: "Booking cancelled", declined: "Request declined", moved: "Time changed", again: "Choose another time",
    reschedule: "Reschedule", cancel: "Cancel booking…", cancelAsk: "Cancel this booking? The host will be told.", cancelYes: "Cancel booking", keep: "Keep it",
    changeNote: (hrs: number) => `The same links are in the e-mail. You can change or cancel up to ${hrs} h before.`,
    tooLate: "This booking can no longer be changed here. Please write to the host.", pickNew: "Choose a new time", moveTo: "Move here",
    trap: "Leave this field empty", movedEnough: "This booking cannot be moved again. You can cancel it or write to the host.",
  },
} as const;

const ICON = {
  clock: '<path d="M12 7v5l3 3"/><circle cx="12" cy="12" r="9"/>',
  video: '<path d="M15 10l4.5-2.5v9L15 14"/><rect x="3" y="6" width="12" height="12" rx="2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  check: '<path d="M5 12l5 5L20 7"/>',
  cal: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>',
};
const icon = (n: keyof typeof ICON) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

const CSS = `:root{color-scheme:light dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.45;--ac:#2563c9;--mut:color-mix(in srgb,CanvasText 62%,Canvas);--ln:color-mix(in srgb,CanvasText 14%,Canvas);--fill:color-mix(in srgb,CanvasText 6%,Canvas)}
@media (prefers-color-scheme:dark){:root{--ac:#7aa7ff}}
*{box-sizing:border-box}body{margin:0;background:color-mix(in srgb,CanvasText 3%,Canvas);color:CanvasText}
header{display:flex;justify-content:space-between;align-items:center;padding:.9rem 1.25rem;font-weight:600}header a{font-weight:500}
a{color:var(--ac)}main{max-width:64rem;margin:0 auto 2rem;padding:0 1rem}
.card{background:Canvas;border:1px solid var(--ln);border-radius:1rem;display:grid;grid-template-columns:17rem 1fr;overflow:hidden}
.info{padding:1.5rem;border-right:1px solid var(--ln)}.main{padding:1.5rem;min-width:0}
.who{display:flex;align-items:center;gap:.5rem;color:var(--mut);font-weight:600}.av{width:1.75rem;height:1.75rem;border-radius:50%;background:var(--ac);color:#fff;display:grid;place-items:center;font-size:.8rem}
h1{font-size:1.5rem;margin:.5rem 0 1rem}h2{font-size:1.05rem;margin:0 0 1rem}.meta{list-style:none;margin:0 0 1rem;padding:0;display:grid;gap:.45rem;color:var(--mut)}
.meta li{display:flex;gap:.5rem;align-items:flex-start}.i{width:1.15rem;height:1.15rem;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.desc{white-space:pre-wrap;overflow-wrap:anywhere}.pick{display:grid;grid-template-columns:1fr 13rem;gap:1.5rem}
.mh{display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem;font-weight:600}.mh a,.mh span.off{display:inline-grid;place-items:center;width:2.75rem;height:2.75rem;border-radius:50%}
.mh span.off{opacity:.35}table{width:100%;border-collapse:collapse;table-layout:fixed}th{font-size:.75rem;color:var(--mut);font-weight:600;padding:.25rem 0}
td{text-align:center;padding:.15rem}td a,td span{display:inline-grid;place-items:center;width:2.75rem;height:2.75rem;border-radius:50%;text-decoration:none}
td span{color:var(--mut)}td a{background:color-mix(in srgb,var(--ac) 12%,Canvas);font-weight:700}td a[aria-current]{background:var(--ac);color:#fff}
.slots{display:grid;gap:.5rem;align-content:start}.slot{display:block;text-align:center;padding:.7rem;border:1.5px solid color-mix(in srgb,var(--ac) 45%,Canvas);border-radius:.75rem;font-weight:700;text-decoration:none}
.tz{display:flex;gap:.5rem;align-items:center;color:var(--mut);margin-top:1rem;flex-wrap:wrap}select,input,textarea{font:inherit;color:inherit;background:Canvas;border:1px solid var(--ln);border-radius:.6rem;padding:.6rem .7rem;min-height:2.75rem}
form.f{display:grid;gap:1rem;max-width:30rem}label{display:grid;gap:.35rem;font-weight:600}.hint{font-weight:400;color:var(--mut);font-size:.85rem}
.chosen{display:flex;justify-content:space-between;align-items:center;gap:1rem;background:var(--fill);border-radius:.75rem;padding:.75rem 1rem;margin-bottom:1.25rem;font-weight:600}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:2.75rem;padding:.6rem 1.25rem;border-radius:.75rem;border:0;background:var(--ac);color:#fff;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}
.btn.sec{background:var(--fill);color:CanvasText}.btn.del{background:Canvas;border:1px solid #c9776f;color:#b3261e}@media (prefers-color-scheme:dark){.btn.del{color:#ffb4ab}}
.when{display:flex;gap:.6rem;align-items:center}.row{display:flex;gap:.75rem;flex-wrap:wrap;align-items:center}.note{background:var(--fill);border-radius:.75rem;padding:.75rem 1rem;margin:0 0 1rem}
.trap{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}.muted{color:var(--mut)}footer{text-align:center;color:var(--mut);font-size:.85rem;margin-top:1.25rem}
@media (max-width:52rem){.card{grid-template-columns:1fr}.info{border-right:0;border-bottom:1px solid var(--ln)}.pick{grid-template-columns:1fr}.slots{grid-template-columns:1fr 1fr}}`;

function send(reply: FastifyReply, status: number, locale: Locale, title: string, body: string, langHref?: string) {
  return reply.code(status)
    .header("content-type", "text/html; charset=utf-8")
    .header("cache-control", "no-store")
    .header("referrer-policy", "no-referrer")
    .header("x-robots-tag", "noindex, nofollow")
    .header("x-frame-options", "DENY")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
    .send(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${h(title)} – remio</title><style>${CSS}</style></head><body><header><span>remio</span>${langHref ? `<a href="${h(langHref)}" lang="${locale === "cs" ? "en" : "cs"}">${h(P[locale].lang)}</a>` : ""}</header>
<main>${body}<footer>${h(P[locale].footer)}</footer></main></body></html>`);
}

const initials = (n: string) => n.trim().split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase() || "R";
const qs = (o: Record<string, string | number | undefined | null>) =>
  "?" + Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
const ZONES = (() => { try { return (Intl as any).supportedValuesOf("timeZone") as string[]; } catch { return ["UTC"]; } })();

function infoPanel(ctx: Ctx, locale: Locale) {
  const t = P[locale];
  const { t: ty } = ctx;
  const host = ty.hostsMode === "solo" ? ctx.ownerName : ctx.hosts.map((x) => x.name).join(", ");
  const where = ty.locationKind === "video" ? [icon("video"), t.video] : ty.locationKind === "phone" ? [icon("phone"), ty.location || t.phone]
    : ty.locationKind === "place" && ty.location ? [icon("pin"), ty.location] : null;
  return `<section class="info"><div class="who"><span class="av" aria-hidden="true">${h(initials(ctx.ownerName))}</span>${h(host)}</div>
<h1>${h(ty.title)}</h1><ul class="meta"><li>${icon("clock")}${ty.durationMin} ${h(t.min)}</li>${where ? `<li>${where[0]}${h(where[1]!)}</li>` : ""}
${ty.approval ? `<li>${icon("check")}${h(t.confirmBy(ctx.ownerName))}</li>` : ""}</ul>${ty.description ? `<p class="desc">${h(ty.description)}</p>` : ""}</section>`;
}

type Q = { lang?: string; tz?: string; month?: string; day?: string; slot?: string; r?: string; e?: string };

/** Query or form values as plain strings: a repeated key or a JSON body gives arrays and objects, which are dropped. */
export function strings(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length <= 4000));
}
/** Text a guest types, without control and direction-override characters; long answers keep their line breaks. */
export const clean = (v: string, lines = false) => v.replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
  .replace(lines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, lines ? "" : " ");

/**
 * A form posted from another site is refused: the guest's link or a page code is the only secret here, but a foreign
 * page could still make many visitors' browsers book in its name, past the limit per address.
 */
export function crossSite(headers: Record<string, string | string[] | undefined>, host: string | undefined) {
  const site = headers["sec-fetch-site"];
  if (site) return site !== "same-origin" && site !== "none";
  const origin = headers.origin;
  if (typeof origin !== "string" || origin === "null") return typeof origin === "string";
  try {
    const o = new URL(origin).host;
    const pub = mailState()?.publicUrl;
    return o !== host && (!pub || o !== new URL(pub).host);
  } catch { return true; }
}

export function bookingPageRoutes(app: FastifyInstance, o: { db: Db; notifier: Notifier; rateMax: number }) {
  const { db } = o;
  const after = (e: Effect, log: any) => {
    void o.notifier.afterWrite({ calendarIds: e.calendarIds }).catch((err) => log.warn({ err: err.message }, "notify failed"));
    for (const p of e.push) void o.notifier.booking(p.userId, p.kind).catch(() => {});
  };
  const typeOf = async (code: string) => {
    if (!CODE_RE.test(code) || !(await bookingsAvailable(db))) return null;
    const [t] = await db.select().from(bookingTypes).where(and(eq(bookingTypes.code, code), isNull(bookingTypes.deletedAt)));
    if (!t || !t.enabled) return null;
    return contextOf(db, t);
  };
  const localeOf = (q: Q, fallback: Locale): Locale => (q.lang === "cs" || q.lang === "en" ? q.lang : fallback);
  const gone = (reply: FastifyReply, locale: Locale = "cs", status = 404) =>
    send(reply, status, locale, "remio", `<div class="card" style="grid-template-columns:1fr"><section class="main"><h1>remio</h1><p>${h(P[locale].unavailable)}</p></section></div>`);

  /** The picker: a month of days with free times, the chosen day's times; or the form for a chosen time. */
  async function picker(reply: FastifyReply, ctx: Ctx, q: Q, note = "", form: Record<string, string> = {}) {
    const locale = localeOf(q, ctx.locale);
    const t = P[locale];
    const tz = q.tz && validTz(q.tz) ? q.tz : ctx.tz;
    const now = Date.now();
    const today = localOf(now, tz).day;
    const last = localOf(now + ctx.t.horizonDays * 86_400_000, tz).day;
    const month = q.month && /^\d{4}-\d{2}$/.test(q.month) && q.month >= today.slice(0, 7) && q.month <= last.slice(0, 7) ? q.month : today.slice(0, 7);
    const first = `${month}-01`, end = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1);
    // slots come per day of the owner's zone; a day more on each side covers any zone of the guest
    const from = first < today ? today : first;
    const raw = from <= end ? await slotsOf(db, ctx, addDays(from, -1), addDays(end > last ? last : end, 1), now) : new Map();
    const byDay = new Map<string, number[]>();
    for (const list of raw.values()) for (const s of list) {
      const d = localOf(s.start, tz).day;
      if (d < first || d > end) continue;
      byDay.set(d, [...(byDay.get(d) ?? []), s.start]);
    }
    const days = [...byDay.keys()].sort();
    const day = q.day && byDay.has(q.day) ? q.day : days[0];
    const base = { lang: q.lang, tz: tz === ctx.tz ? undefined : tz, r: q.r };
    const langHref = `${reply.request.url.split("?")[0]}${qs({ ...base, month, day, lang: locale === "cs" ? "en" : "cs" })}`;
    const lang = locale === "cs" ? "cs-CZ" : "en-GB";
    const timeF = new Intl.DateTimeFormat(lang, { timeZone: tz, hour: "2-digit", minute: "2-digit" });
    const dayF = new Intl.DateTimeFormat(lang, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
    const fullF = new Intl.DateTimeFormat(lang, { timeZone: tz, weekday: "long", day: "numeric", month: "long" });
    const tzName = new Intl.DateTimeFormat(lang, { timeZone: tz, timeZoneName: "short" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";

    // the chosen time: the form (or, when moving a booking, one button)
    const slot = Number(q.slot);
    if (q.slot && [...byDay.values()].some((l) => l.includes(slot))) {
      const when = `${fullF.format(slot)}, ${timeF.format(slot)}–${timeF.format(slot + ctx.t.durationMin * 60_000)}`;
      const back = qs({ ...base, month, day });
      const hidden = `<input type="hidden" name="slot" value="${slot}"><input type="hidden" name="tz" value="${h(tz)}"><input type="hidden" name="lang" value="${locale}">`;
      const fields = q.r
        ? `<input type="hidden" name="r" value="${h(q.r)}"><div class="row"><button class="btn">${h(t.moveTo)}</button></div>`
        : `<label>${h(t.name)}<input name="name" autocomplete="name" required maxlength="200" value="${h(form.name ?? "")}"></label>
<label>${h(t.email)}<input name="email" type="email" autocomplete="email" required maxlength="254" value="${h(form.email ?? "")}"><span class="hint">${h(t.emailHint)}</span></label>
${ctx.t.questions.map((x) => `<label>${h(x.label)}${x.required ? "" : `<span class="hint">${h(t.optional)}</span>`}${x.long
    ? `<textarea name="q_${x.id}" rows="3" maxlength="2000"${x.required ? " required" : ""}>${h(form[`q_${x.id}`] ?? "")}</textarea>`
    : `<input name="q_${x.id}" maxlength="2000"${x.required ? " required" : ""} value="${h(form[`q_${x.id}`] ?? "")}">`}</label>`).join("")}
<div class="trap" aria-hidden="true"><label>${h(t.trap)}<input name="website" tabindex="-1" autocomplete="off"></label></div>
<div class="row"><button class="btn">${h(ctx.t.approval ? t.request : t.book)}</button>${ctx.t.approval ? `<span class="muted">${h(t.approval(ctx.ownerName))}</span>` : ""}</div>`;
      return send(reply, 200, locale, ctx.t.title, `<div class="card">${infoPanel(ctx, locale)}<section class="main">
<div class="chosen"><span class="when">${icon("cal")}${h(when)}</span><a href="${h(back)}">${h(t.changeTime)}</a></div>
${note ? `<p class="note" role="alert">${h(note)}</p>` : ""}<form class="f" method="post">${hidden}${fields}</form></section></div>`, langHref);
    }

    // the month
    const [y, m] = month.split("-").map(Number) as [number, number];
    const prev = month > today.slice(0, 7) ? `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}` : null;
    const next = month < last.slice(0, 7) ? `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}` : null;
    const monthName = new Intl.DateTimeFormat(lang, { timeZone: "UTC", month: "long", year: "numeric" }).format(Date.parse(`${first}T12:00:00Z`));
    const wd = [...Array(7)].map((_, i) => new Intl.DateTimeFormat(lang, { timeZone: "UTC", weekday: "short" }).format(Date.UTC(2024, 0, 1 + i)));
    const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
    const cells: string[] = [...Array(lead)].map(() => "<td></td>");
    for (let d = first; d <= end; d = addDays(d, 1)) {
      const label = dayF.format(Date.parse(`${d}T12:00:00Z`));
      cells.push(byDay.has(d)
        ? `<td><a href="${h(qs({ ...base, month, day: d }))}" aria-label="${h(label)}"${d === day ? ' aria-current="date"' : ""}>${Number(d.slice(8))}</a></td>`
        : `<td><span aria-label="${h(label)}">${Number(d.slice(8))}</span></td>`);
    }
    while (cells.length % 7) cells.push("<td></td>");
    const rows = [...Array(cells.length / 7)].map((_, i) => `<tr>${cells.slice(i * 7, i * 7 + 7).join("")}</tr>`).join("");
    const nav = (to: string | null, label: string, ic: "left" | "right") =>
      to ? `<a href="${h(qs({ ...base, month: to }))}" aria-label="${h(label)}">${icon(ic)}</a>` : `<span class="off" aria-hidden="true">${icon(ic)}</span>`;
    const slots = day
      ? `<h2>${h(dayF.format(Date.parse(`${day}T12:00:00Z`)))}</h2><div class="slots">${byDay.get(day)!.map((s) =>
        `<a class="slot" href="${h(qs({ ...base, month, day, slot: s }))}">${h(timeF.format(s))}</a>`).join("")}</div>`
      : `<p class="muted">${h(days.length ? t.noDay : t.noMonth)}</p>${next ? `<p><a href="${h(qs({ ...base, month: next }))}">${h(t.next)}</a></p>` : ""}`;
    const zones = `<form class="tz" method="get">${icon("globe")}<label for="tz">${h(t.inTz)}</label>
<select id="tz" name="tz">${(ZONES.includes(tz) ? ZONES : [tz, ...ZONES]).map((z) => `<option${z === tz ? " selected" : ""}>${h(z)}</option>`).join("")}</select>
<input type="hidden" name="month" value="${month}">${q.lang ? `<input type="hidden" name="lang" value="${locale}">` : ""}${q.r ? `<input type="hidden" name="r" value="${h(q.r)}">` : ""}
<button class="btn sec">${h(t.change)}</button><span>${h(tzName)}</span></form>`;
    return send(reply, 200, locale, ctx.t.title, `<div class="card">${infoPanel(ctx, locale)}<section class="main">
<h2>${h(q.r ? t.pickNew : t.choose)}</h2>${note ? `<p class="note" role="alert">${h(note)}</p>` : ""}
<div class="pick"><div><div class="mh">${nav(prev, t.prev, "left")}<span>${h(monthName)}</span>${nav(next, t.next, "right")}</div>
<table><thead><tr>${wd.map((w) => `<th scope="col">${h(w)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>${zones}</div>
<div>${slots}</div></div></section></div>`, langHref);
  }

  /** The guest's booking: its state, and rescheduling or cancelling while that is still allowed. */
  async function own(reply: FastifyReply, token: string, q: Q & { new?: string; moved?: string; cancel?: string }, note = "") {
    const id = bookingOfToken(token);
    if (!id) return gone(reply);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    if (!b) return gone(reply);
    const [t] = await db.select().from(bookingTypes).where(eq(bookingTypes.id, b.typeId));
    const [ev] = b.eventId ? await db.select().from(events).where(eq(events.id, b.eventId)) : [];
    const [host] = await db.select({ name: users.displayName, status: users.status }).from(users).where(eq(users.id, b.hostId));
    if (!t || host?.status === "blocked") return gone(reply);
    const locale = localeOf(q, b.locale);
    const p = P[locale];
    const state = effective(b, ev);
    const { start, end } = timesOf(b, ev);
    const lang = locale === "cs" ? "cs-CZ" : "en-GB";
    const when = `${new Intl.DateTimeFormat(lang, { timeZone: b.guestTz, weekday: "long", day: "numeric", month: "long" }).format(start)}, ${
      new Intl.DateTimeFormat(lang, { timeZone: b.guestTz, hour: "2-digit", minute: "2-digit" }).formatRange(start, end)}`;
    const name = host?.name || "remio";
    const head = state === "cancelled" ? p.cancelled : state === "declined" ? p.declined : q.moved ? p.moved
      : state === "pending" ? p.sent : p.booked;
    const lead = state === "pending" && q.new ? p.sentLead(name) : state === "confirmed" && q.new ? p.bookedLead : "";
    const may = guestMayChange(t, b, ev);
    const self = `/bm/${token}`;
    let actions = "";
    if (may && q.cancel) {
      actions = `<form method="post" class="row"><p class="note" style="flex-basis:100%">${h(p.cancelAsk)}</p><input type="hidden" name="lang" value="${locale}">
<button class="btn del" name="action" value="cancel">${h(p.cancelYes)}</button><a class="btn sec" href="${h(self + qs({ lang: q.lang }))}">${h(p.keep)}</a></form>`;
    } else if (may) {
      actions = `<div class="row">${b.reschedules < RESCHEDULES_MAX ? `<a class="btn sec" href="${h(`/b/${t.code}${qs({ r: token, tz: b.guestTz, lang: q.lang })}`)}">${h(p.reschedule)}</a>\n` : ""}<a class="btn del" href="${h(self + qs({ cancel: 1, lang: q.lang }))}">${h(p.cancel)}</a></div><p class="muted">${h(p.changeNote(Math.round(t.changeNoticeMin / 60)))}</p>`;
    } else if (state === "pending" || state === "confirmed") {
      actions = `<p class="muted">${h(p.tooLate)}</p>`;
    } else if (t.enabled && !t.deletedAt) {
      actions = `<a class="btn" href="${h(`/b/${t.code}${qs({ lang: q.lang })}`)}">${h(p.again)}</a>`;
    }
    const langHref = self + qs({ lang: locale === "cs" ? "en" : "cs" });
    return send(reply, 200, locale, head, `<div class="card" style="grid-template-columns:1fr"><section class="main">
<p class="who"><span class="av" aria-hidden="true">${h(initials(name))}</span>${h(name)} · ${h(t.title)}</p><h1>${h(head)}</h1>
${lead ? `<p>${h(lead)}</p>` : ""}${note ? `<p class="note" role="alert">${h(note)}</p>` : ""}
<div class="chosen"><span class="when">${icon("cal")}${h(when)}${state === "pending" ? ` · ${h(p.waiting)}` : ""}</span><span class="muted">${h(b.guestTz)}</span></div>
${actions}</section></div>`, langHref);
  }

  app.register(async (scope) => {
    scope.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 32 * 1024 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(body as string)));
    });
    const read = { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } };
    // a booking writes to someone's calendar and sends e-mail: few per address, whatever the form says
    const write = { config: { rateLimit: { max: o.rateMax, timeWindow: "10 minutes" } } };

    scope.get("/b/:code", read, async (req, reply) => {
      const ctx = await typeOf((req.params as { code: string }).code);
      const q = strings(req.query) as Q;
      if (!ctx) return gone(reply, q.lang === "en" ? "en" : "cs");
      if (q.r) { // moving a booking: the link must belong to a booking of this type
        const id = bookingOfToken(q.r);
        const [b] = id ? await db.select({ typeId: bookings.typeId }).from(bookings).where(eq(bookings.id, id)) : [];
        if (b?.typeId !== ctx.t.id) return gone(reply, localeOf(q, ctx.locale));
      }
      return picker(reply, ctx, q);
    });

    scope.post("/b/:code", write, async (req, reply) => {
      const code = (req.params as { code: string }).code;
      const ctx = await typeOf(code);
      const f = strings(req.body);
      const q: Q = { lang: f.lang, tz: f.tz, slot: f.slot, r: f.r };
      if (!ctx || crossSite(req.headers, req.headers.host)) return gone(reply, f.lang === "en" ? "en" : "cs", ctx ? 403 : 404);
      const locale = localeOf(q, ctx.locale);
      const t = P[locale];
      // a start the page could have offered: whole milliseconds, from now to the horizon (a day either side)
      const raw = Number(f.slot), now = Date.now();
      const start = /^\d{1,15}$/.test(f.slot ?? "") && raw > now - 86_400_000 && raw < now + (ctx.t.horizonDays + 1) * 86_400_000 ? raw : NaN;
      const tz = f.tz && validTz(f.tz) ? f.tz : ctx.tz;
      const day = Number.isFinite(start) ? localOf(start, tz).day : undefined;
      const retry = (note: string, keep = true) => picker(reply, ctx, { ...q, month: day?.slice(0, 7), day, slot: keep ? f.slot : undefined }, note, f);

      if (f.r) {
        const id = bookingOfToken(f.r);
        const [b] = id ? await db.select({ typeId: bookings.typeId }).from(bookings).where(eq(bookings.id, id)) : [];
        if (!id || b?.typeId !== ctx.t.id) return gone(reply, locale);
        if (!Number.isFinite(start)) return retry(t.taken, false);
        const r = await guestReschedule(db, id, start);
        if (!r.ok) return r.error === "taken" ? retry(t.taken, false) : own(reply, f.r, { lang: f.lang }, r.error === "limit" ? t.movedEnough : t.tooLate);
        after(r.effect, req.log);
        return reply.redirect(`/bm/${f.r}${qs({ moved: 1, lang: f.lang })}`, 303);
      }
      // a filled trap is a robot: it is told the request went out, and nothing is written
      if (f.website) return send(reply, 200, locale, t.sent, `<div class="card" style="grid-template-columns:1fr"><section class="main"><h1>${h(t.sent)}</h1></section></div>`);
      const parsed = z.object({
        name: z.string().transform((v) => clean(v).trim()).pipe(z.string().min(1).max(200)),
        email: z.string().trim().toLowerCase().max(254).email(),
      }).safeParse(f);
      const answers = ctx.t.questions.map((x) => ({ label: x.label, answer: clean(f[`q_${x.id}`] ?? "", x.long).trim().slice(0, 2000), required: x.required }));
      if (!parsed.success || answers.some((a) => a.required && !a.answer) || !Number.isFinite(start)) return retry(t.invalid);
      const r = await createBooking(db, ctx.t, start, {
        name: parsed.data.name, email: parsed.data.email, tz, locale,
        answers: answers.filter((a) => a.answer).map(({ label, answer }) => ({ label, answer })),
      });
      if (!r.ok) return r.error === "taken" ? retry(t.taken, false) : r.error === "limit" ? retry(t.limit) : gone(reply, locale);
      after(r.effect, req.log);
      return reply.redirect(`/bm/${bookingToken(r.id)}${qs({ new: 1, lang: f.lang })}`, 303);
    });

    scope.get("/bm/:token", read, async (req, reply) => own(reply, (req.params as { token: string }).token, strings(req.query)));

    scope.post("/bm/:token", write, async (req, reply) => {
      const token = (req.params as { token: string }).token;
      const f = strings(req.body);
      const id = bookingOfToken(token);
      if (!id) return gone(reply);
      if (crossSite(req.headers, req.headers.host)) return gone(reply, f.lang === "en" ? "en" : "cs", 403);
      if (f.action === "cancel") {
        const r = await guestCancel(db, id);
        if (r.ok) after(r.effect, req.log);
        else return own(reply, token, { lang: f.lang }, P[f.lang === "en" ? "en" : "cs"].tooLate);
      }
      return reply.redirect(`/bm/${token}${qs({ lang: f.lang })}`, 303);
    });
  });
}
