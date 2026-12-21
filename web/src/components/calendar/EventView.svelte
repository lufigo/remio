<script lang="ts">
  import { describeRule } from "../../lib/calcore";
  import { addDays, localDate, viewerTz } from "../../lib/calendar";
  import { fmtDayLong, fmtRange, fmtTime, locale } from "../../lib/calfmt";
  import { i18n, t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import FindTime from "../bookings/FindTime.svelte";
  import { alarmText } from "./alarms";
  import { attendeesOf, RESP_LABEL, RESPONSES, selectedEvent } from "./event.svelte";
  import { mapUrl, safeUrl, serviceName, shortUrl } from "./links";

  /** An event to read (design "Událost"): cards of what matters, editing is one button away. Used by the popover and the day view's side panel. */
  const sel = selectedEvent();
  const people = attendeesOf(sel);
  const o = $derived(sel.o);
  const ev = $derived(o?.ev);
  const att = $derived(people.value);
  const guests = $derived(o && !o.ev.busy ? store.guestsOf(o.master.id) : []);
  const count = $derived((att?.attendees.length ?? 0) + guests.length);
  const alarms = $derived(o ? store.alarmsOf(o.master.id) : []);
  const rule = $derived.by(() => { try { return o?.master.rrule ? describeRule(o.master.rrule, o.master.start, o.master.startTz, i18n.lang) : ""; } catch { return ""; } });
  const lower = (s: string) => s.charAt(0).toLocaleLowerCase(locale()) + s.slice(1);
  const when = $derived.by(() => {
    if (!o) return "";
    if (o.allDay) {
      const last = addDays(o.end, -1);
      return last > o.start ? `${lower(fmtDayLong(o.start))} – ${lower(fmtDayLong(last))}` : `${lower(fmtDayLong(o.start))} · ${t("calAllDay")}`;
    }
    const a = localDate(o.startMs), b = localDate(Math.max(o.startMs, o.endMs - 1));
    return a === b ? `${lower(fmtDayLong(a))} · ${fmtRange(o.startMs, o.endMs)}` : `${lower(fmtDayLong(a))} ${fmtTime(o.startMs)} – ${lower(fmtDayLong(localDate(o.endMs)))} ${fmtTime(o.endMs)}`;
  });
  const zone = $derived(o && !o.allDay && o.startTz && o.startTz !== viewerTz() ? o.startTz : null);
  const linked = $derived(o ? store.linksOf("event", o.master.id).filter((l) => l.type === "task").map((l) => store.tasks.find((x) => x.id === l.id)!).filter(Boolean) : []);
  const writable = $derived(store.calendars.filter((c) => store.canEdit(c.id)));
  let finding = $state(false);

  function more(e: MouseEvent) {
    const x = o!;
    store.openMenu(e, [
      ...(!x.ev.busy && (!sel.member || sel.ro) && !x.invite ? writable.map((c) => ({ label: t("calCopyToCal", c.name), icon: "copy", run: () => store.copyOcc(x, c.id) })) : []),
      ...(!x.ev.busy ? store.lists.map((l) => ({ label: t("calTaskIn", l.name), icon: "checkbox", run: () => store.convertEventToTask(x, l.id) })) : []),
      ...(!sel.ro && sel.member ? ["sep" as const, { label: t("calDeleteEvent"), icon: "trash", danger: true, run: () => store.deleteOcc(x) }] : []),
    ]);
  }
  const initial = (n: string) => n.trim().charAt(0).toUpperCase() || "?";
</script>

{#if o && ev && att && finding}<FindTime {o} {att} onclose={() => (finding = false)} />{/if}
{#if o && ev}
  {@const join = safeUrl(ev.conferenceUrl)}
  {@const link = safeUrl(ev.url)}
  <div class="evw" style:--ec={ev.color ?? o.cal.color}>
    <header>
      <h2>{ev.busy ? t("calBusy") : ev.title || t("untitled")}</h2>
      <p>{when}{#if ev.status === "tentative"}{` · ${t("calTentative")}`}{/if}</p>
      {#if zone}<p>{t("calZone", zone)}</p>{/if}
    </header>

    {#if o.invite}
      <div class="answer">
        <h3>{t("calYourAnswer")}{#if att?.organizer}{" · "}{t("calInvitedBy", att.organizer.display_name)}{/if}</h3>
        <div class="seg" role="radiogroup" aria-label={t("calYourAnswer")}>
          {#each RESPONSES as r (r)}
            <button role="radio" aria-checked={o.invite.response === r} class:on={o.invite.response === r} onclick={() => store.respond(o.invite!, { response: r })}>{t(RESP_LABEL[r])}</button>
          {/each}
        </div>
        <label class="card line"><span class="grow">{t("calShowIn")}</span>
          <select value={o.invite.displayCalendarId ?? ""} onchange={(e) => store.respond(o.invite!, { display_calendar_id: e.currentTarget.value || null })}>
            <option value="">{t("calDefaultCal")}</option>
            {#each store.calendars.filter((c) => c.role === "owner") as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select></label>
      </div>
    {/if}

    {#if ev.conferenceUrl || ev.location || link}
      <ul class="card">
        {#if ev.conferenceUrl}
          <li class="line"><Icon name="video" size={15} />
            <span class="grow">{serviceName(ev.conferenceUrl) ?? t("calVideo")}<small>{shortUrl(ev.conferenceUrl)}</small></span>
            {#if join}<a class="btn primary sm" href={join} target="_blank" rel="noopener noreferrer">{t("calJoin")}</a>{/if}</li>
        {/if}
        {#if ev.location}
          <li class="line"><Icon name="mappin" size={15} /><span class="grow">{ev.location}</span>
            <a class="lnk" href={mapUrl(ev.location)} target="_blank" rel="noopener noreferrer" aria-label={t("calOpenMap")}>{t("calMaps")}</a></li>
        {/if}
        {#if link}
          <li class="line"><Icon name="link" size={15} /><a class="grow lnk url" href={link} target="_blank" rel="noopener noreferrer">{shortUrl(link)}</a></li>
        {/if}
      </ul>
    {/if}

    {#if count}
      <div class="h3row"><h3>{t("calAttendees")} · {count}</h3>
        {#if att?.attendees.length && !sel.ro && !o.allDay}<button class="lnk" onclick={() => (finding = true)}>{t("bk_findTime")}</button>{/if}</div>
      <ul class="card">
        {#if att?.organizer}
          <li class="line"><span class="av sm" aria-hidden="true">{initial(att.organizer.display_name)}</span><span class="grow">{att.organizer.display_name}</span><span class="rl">{t("calOrganizer")}</span></li>
        {/if}
        {#each att?.attendees ?? [] as a (a.user_id)}
          <li class="line"><span class="av sm" style:--c="#3f7d45" aria-hidden="true">{initial(a.display_name)}</span>
            <span class="grow">{a.display_name}{#if a.user_id === store.me?.id}{" "}({t("you")}){/if}</span>
            <span class="rl {a.response}">{t(RESP_LABEL[a.response])}</span></li>
        {/each}
        {#each guests as g (g.id)}
          <li class="line"><span class="av sm" style:--c="#6b7280" aria-hidden="true"><Icon name="mail" size={11} /></span>
            <span class="grow">{g.name ?? g.email}<small>{g.name ? g.email : t("calGuestEmail")}</small></span>
            <span class="rl {g.response}">{t(RESP_LABEL[g.response])}</span></li>
        {/each}
      </ul>
    {/if}

    <ul class="card">
      <li class="line"><Icon name="cal" size={15} /><span class="grow">{o.cal.name}</span>
        {#if o.cal.shared || sel.ro}<span class="rl">{[o.cal.shared ? t("calSharedWord") : "", sel.ro && !ev.busy ? t("roleRead") : ""].filter(Boolean).join(" · ")}</span>{/if}</li>
      {#each alarms as a (a.id)}
        <li class="line"><Icon name="bell" size={15} /><span class="grow">{alarmText(a.offset ?? 0, o.allDay)}</span>{#if a.urgent}<span class="rl">{t("urgent")}</span>{/if}</li>
      {/each}
      {#if ev.travelMin && !o.allDay}<li class="line"><Icon name="car" size={15} /><span class="grow">{t("calTravel")}: {t("alarmMinutes", String(ev.travelMin))}</span></li>{/if}
      {#if rule}<li class="line"><Icon name="repeat" size={15} /><span class="grow">{rule}</span></li>{/if}
      {#if ev.private}<li class="line"><Icon name="lock" size={15} /><span class="grow">{t("calPrivate")}</span></li>{/if}
      {#if ev.transparency === "free"}<li class="line"><Icon name="clock" size={15} /><span class="grow">{t("calFree")}</span></li>{/if}
    </ul>

    {#if ev.notes}<div class="card line notes"><Icon name="text" size={15} /><p class="grow">{ev.notes}</p></div>{/if}

    {#if linked.length}
      <ul class="card">
        {#each linked as x (x.id)}
          <li><button class="line" onclick={() => { store.calSel = null; store.selectedId = x.id; }}>
            <Icon name="checkbox" size={15} /><span class="grow">{x.title || t("untitled")}</span><span class="rl">{store.lists.find((l) => l.id === x.listId)?.name}</span></button></li>
        {/each}
      </ul>
    {/if}

    {#if !ev.busy}
      <footer>
        <button class="pill" title="E" onclick={() => (store.calEditing = true)}><Icon name="edit" size={14} />{t("calEdit")}</button>
        <button class="pill dots" aria-label={t("moreActions")} aria-haspopup="menu" onclick={more}><Icon name="dots" size={16} /></button>
      </footer>
    {/if}
  </div>
{/if}

<style>
  .evw{display:flex;flex-direction:column;gap:0.625rem;font-size:0.8125rem}
  header{border-left:3px solid var(--ec);border-radius:2px;padding-left:0.625rem;margin-right:2rem}
  h2{font-size:1.0625rem;font-weight:700;letter-spacing:-.02em;overflow-wrap:anywhere}
  header p{color:var(--muted);font-size:0.8125rem}
  h3{font-size:0.6875rem;font-weight:600;color:var(--muted);margin:0 0.25rem}
  .h3row{display:flex;align-items:center;justify-content:space-between;margin-bottom:-0.375rem}
  ul{list-style:none;margin:0;padding:0}
  .card{background:var(--bg);border:1px solid var(--line);border-radius:10px;overflow:hidden;flex:none}
  .line{display:flex;align-items:center;gap:0.625rem;min-height:2.25rem;padding:0.3125rem 0.625rem;width:100%;text-align:left}
  .line>:global(.i){color:var(--muted)}
  li+li{border-top:1px solid var(--line)}
  .grow{flex:1;min-width:0;overflow-wrap:anywhere}
  .grow small{display:block;color:var(--muted);font-size:0.75rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .rl{color:var(--muted);font-size:0.75rem}
  .rl.accepted{color:var(--green)}
  .rl.declined{color:var(--red)}
  .btn{text-decoration:none}
  .lnk{color:var(--accent);font-weight:600;font-size:0.75rem;text-decoration:none}
  .url{font-size:0.8125rem;font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .notes{align-items:flex-start;padding-top:0.5rem;padding-bottom:0.5rem}
  .notes p{white-space:pre-wrap;margin:0}
  .answer{display:grid;gap:0.375rem}
  .answer select{max-width:11rem}
  .seg{display:flex;padding:2px;border-radius:99px;background:var(--fill);font-weight:600}
  .seg button{flex:1;padding:0.3125rem 0.5rem;border-radius:99px;text-align:center;color:var(--muted)}
  .seg button.on{background:var(--bg);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.14)}
  footer{display:flex;justify-content:space-between;gap:0.5rem}
  .pill{display:inline-flex;align-items:center;gap:0.375rem;border:1px solid var(--line);border-radius:99px;background:var(--bg);padding:0.3125rem 0.75rem;font-weight:600;min-height:2rem}
  .dots{padding:0.3125rem 0.5rem}
  @media (pointer:coarse){.pill{min-height:2.75rem;min-width:2.75rem;justify-content:center}.line{min-height:2.75rem}}
</style>
