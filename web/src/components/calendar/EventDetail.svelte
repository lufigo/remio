<script lang="ts">
  import { describeRule } from "../../lib/calcore";
  import { addDays, CAL_COLORS, findOcc, type Response, localDate, localMs, presetRule, ruleEnd, rulePreset, viewerTz, wallIn, withEnd, type Preset, type RuleEnd } from "../../lib/calendar";
  import { fmtRange } from "../../lib/calfmt";
  import { i18n, t } from "../../lib/i18n.svelte";
  import { overridesOf } from "../../lib/series";
  import { store, type Attendees } from "../../lib/store.svelte";
  import { isDeleted } from "../../lib/merge";
  import Icon from "../Icon.svelte";
  import { ALLDAY_CHOICES, alarmText, TIMED_CHOICES } from "./alarms";
  import FindTime from "../bookings/FindTime.svelte";

  /** The detail pane of an event (WebKalUdalost). Changes of a series ask for their scope first (D-103). */
  const o = $derived(store.calSel && store.calReady ? findOcc(store.recs.event, store.calMap, store.calSel.id, store.calSel.rid, store.invitedAll) : null);
  $effect(() => { if (store.calSel && store.calReady && !o) store.calSel = null; }); // deleted, or the access is gone
  const ev = $derived(o?.ev);
  const ro = $derived(!o || !store.canEditOcc(o));
  /** A member of the event's calendar, not only an invited guest. */
  const member = $derived(!!o && store.calMap.has(o.master.calendarId));
  const ownCal = $derived(o ? store.calMap.get(o.master.calendarId) ?? null : null);

  // attendees (D-091): names from the server, reloaded when the rows change
  let att = $state<Attendees | null>(null);
  const attSig = $derived(o ? `${o.master.id}:${Object.values(store.recs.event_attendee).filter((r) => r.fields.event_id?.v === o.master.id).map((r) => `${r.id}${isDeleted(r)}${r.fields.response?.v}`).join()}` : "");
  $effect(() => {
    const sig = attSig, cur = o;
    if (!cur || cur.ev.busy || (!member && !cur.invite)) { att = null; return; }
    const h = setTimeout(() => { store.attendeesOf(cur).then((r) => { if (sig === attSig) att = r; }, () => (att = null)); }, 150);
    return () => clearTimeout(h);
  });
  /** Who may invite: Owner and Edits in a calendar of their own kind `local`, for events whose content they see (D-091). */
  const canInvite = $derived(!!o && member && !ro && ownCal?.kind === "local");
  let q = $state("");
  let finding = $state(false);
  // guests by e-mail (D-107): kept in sync like attendees, the server mails them
  const guests = $derived(o && !o.ev.busy ? store.guestsOf(o.master.id) : []);
  $effect(() => { if (canInvite && !store.invitations) void store.loadInvitations(); });
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const asEmail = $derived(EMAIL.test(q.trim()) && !guests.some((g) => g.email === q.trim().toLowerCase()) ? q.trim() : null);
  let found = $state<{ id: string; display_name: string }[] | null>(null);
  $effect(() => {
    const v = q.trim();
    if (v.length < 2) { found = null; return; }
    const h = setTimeout(async () => {
      try { const r = await store.searchUsers(v); if (v === q.trim()) found = r.filter((u) => u.id !== store.me?.id && !att?.attendees.some((a) => a.user_id === u.id)); } catch { found = []; }
    }, 250);
    return () => clearTimeout(h);
  });
  const RESPONSES: Response[] = ["accepted", "tentative", "declined"];
  const RESP_LABEL = { needs_action: "calRespNone", accepted: "calRespYes", tentative: "calRespMaybe", declined: "calRespNo" } as const;
  const alarms = $derived(o ? store.alarmsOf(o.master.id) : []);
  const preset = $derived<Preset>(o ? rulePreset(o.master.rrule) : "none");
  const end = $derived<RuleEnd>(o ? ruleEnd(o.master.rrule) : { kind: "never" });
  const ruleText = $derived.by(() => { try { return o?.master.rrule ? describeRule(o.master.rrule, o.master.start, o.master.startTz, i18n.lang) : ""; } catch { return o?.master.rrule ?? ""; } });
  const zone = $derived(o && !o.allDay && o.startTz && o.startTz !== viewerTz() ? o.startTz : null);
  const linked = $derived(o ? store.linksOf("event", o.master.id).filter((l) => l.type === "task").map((l) => store.tasks.find((x) => x.id === l.id)!).filter(Boolean) : []);
  const writable = $derived(store.calendars.filter((c) => store.canEdit(c.id)));

  const edit = (patch: Record<string, unknown>) => { if (o && !ro) store.editOcc(o, patch); };
  /** A text field commits when it loses focus, and only when it changed. */
  function text(name: string, value: string, old: string | null) {
    const vNew = value.trim();
    if (vNew !== (old ?? "").trim()) edit({ [name]: name === "title" || name === "notes" ? vNew : vNew || null });
  }
  // times are shown in the browser's zone and written back in the event's own zone
  const localStart = $derived(o ? (o.allDay ? o.start : wallIn(o.startMs, null)) : "");
  const localEnd = $derived(o ? (o.allDay ? addDays(o.end, -1) : wallIn(o.endMs, null)) : "");
  function setStart(date: string, time: string) {
    if (!o) return;
    if (o.allDay) { const len = Math.max(1, Math.round((localMs(o.end) - localMs(o.start)) / 86400000)); edit({ start: date, end: addDays(date, len) }); return; }
    const s = localMs(`${date}T${time}`), d = o.endMs - o.startMs;
    if (Number.isNaN(s)) return;
    edit({ start: wallIn(s, o.startTz), end: wallIn(s + d, o.endTz) });
  }
  function setEnd(date: string, time: string) {
    if (!o) return;
    if (o.allDay) { if (date >= o.start) edit({ end: addDays(date, 1) }); return; }
    const e = localMs(`${date}T${time}`);
    if (Number.isNaN(e) || e < o.startMs) return;
    edit({ end: wallIn(e, o.endTz) });
  }
  function setAllDay(on: boolean) {
    if (!o) return;
    if (on) { const a = localDate(o.startMs), b = localDate(Math.max(o.startMs, o.endMs - 1)); edit({ start: a, start_tz: null, end: addDays(b, 1), end_tz: null }); }
    else { const tz = viewerTz(), s = localMs(`${o.start}T09:00`); edit({ start: wallIn(s, tz), start_tz: tz, end: wallIn(s + 3600000, tz), end_tz: tz }); }
  }
  // the rule belongs to the whole series, so it changes the master without asking
  function setRule(p: Preset) {
    if (!o || ro) return;
    const r = presetRule(p, o.master.start, o.master.rrule);
    // without a rule the changed occurrences have nothing to belong to: they go with it
    const gone = r ? [] : overridesOf(store.recs.event, o.master.id).map((x) => ({ entity: "event" as const, id: x.id, calendarId: o.master.calendarId, fields: {}, deleted: true }));
    store.applyCal([{ entity: "event", id: o.master.id, calendarId: o.master.calendarId, fields: { rrule: r, ...(r ? {} : { exdates: [], rdates: [] }) } }, ...gone]);
    store.calSel = { id: o.master.id, rid: r ? (o.recurrenceId ?? o.master.start) : null };
  }
  function setRuleEnd(e: RuleEnd) {
    if (!o?.master.rrule || ro) return;
    store.applyCal([{ entity: "event", id: o.master.id, calendarId: o.master.calendarId, fields: { rrule: withEnd(o.master.rrule, e, o.master.start, o.master.startTz) } }]);
  }
  const PRESETS: Preset[] = ["none", "daily", "weekdays", "weekly", "biweekly", "monthly", "yearly"];
  const TRAVEL = [0, 15, 30, 45, 60, 90, 120];
  // only https links, and none with a user name in them (https://bank.cz@evil.example looks like the bank)
  const safeUrl = (u: string | null) => {
    if (!u || !/^https:\/\//i.test(u)) return null;
    try { const x = new URL(u); return x.username || x.password ? null : u; } catch { return null; }
  };
  const mapUrl = (q: string) => `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}`;
</script>

{#if o && ev && att && finding}<FindTime {o} {att} onclose={() => (finding = false)} />{/if}
{#if o && ev}
  <aside class="detail" aria-label={t("calEventDetail")} style:--ec={ev.color ?? o.cal.color}>
    <div class="top">
      <span class="dot" aria-hidden="true"></span>
      {#if ro}<h2>{ev.busy ? t("calBusy") : ev.title || t("untitled")}</h2>
      {:else}{#key ev.title}<input class="ttl" value={ev.title} placeholder={t("untitled")} aria-label={t("title")} maxlength="1000"
        onblur={(e) => text("title", e.currentTarget.value, ev.title)} onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />{/key}{/if}
      <button class="x" aria-label={t("close")} onclick={() => (store.calSel = null)}><Icon name="close" size={18} /></button>
    </div>
    <p class="cal">{[o.cal.name, o.invite && att?.organizer ? t("calInvitedBy", att.organizer.display_name) : o.cal.shared ? t("sharedWith") : "", ro && !ev.busy ? t("roleRead") : ""].filter(Boolean).join(" · ")}</p>

    {#if o.invite}
      <section class="inv">
        <h3>{t("calYourAnswer")}</h3>
        <div class="seg" role="radiogroup" aria-label={t("calYourAnswer")}>
          {#each RESPONSES as r (r)}
            <button role="radio" aria-checked={o.invite.response === r} class:on={o.invite.response === r} onclick={() => store.respond(o.invite!, { response: r })}>{t(RESP_LABEL[r])}</button>
          {/each}
        </div>
        <label class="fld"><span>{t("calShowIn")}</span>
          <select value={o.invite.displayCalendarId ?? ""} onchange={(e) => store.respond(o.invite!, { display_calendar_id: e.currentTarget.value || null })}>
            <option value="">{t("calDefaultCal")}</option>
            {#each store.calendars.filter((c) => c.role === "owner") as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select></label>
        {#if !o.master.attendeesEdit}<p class="hint">{t("calInviteReadOnly")}</p>{/if}
      </section>
    {/if}

    <section>
      <h3>{t("calWhen")}</h3>
      {#if ro}
        <p>{o.allDay ? t("calAllDay") : fmtRange(o.startMs, o.endMs)}</p>
      {:else}
        <label class="chk"><input type="checkbox" checked={o.allDay} onchange={(e) => setAllDay(e.currentTarget.checked)} />{t("calAllDay")}</label>
        <div class="tm">
          <span>{t("calStarts")}</span>
          <input type="date" value={localStart.slice(0, 10)} onchange={(e) => setStart(e.currentTarget.value, localStart.slice(11, 16))} aria-label={t("calStartDate")} />
          {#if !o.allDay}<input type="time" step="300" value={localStart.slice(11, 16)} onchange={(e) => setStart(localStart.slice(0, 10), e.currentTarget.value)} aria-label={t("calStartTime")} />{/if}
          <span>{t("calEnds")}</span>
          <input type="date" value={localEnd.slice(0, 10)} min={localStart.slice(0, 10)} onchange={(e) => setEnd(e.currentTarget.value, localEnd.slice(11, 16))} aria-label={t("calEndDate")} />
          {#if !o.allDay}<input type="time" step="300" value={localEnd.slice(11, 16)} onchange={(e) => setEnd(localEnd.slice(0, 10), e.currentTarget.value)} aria-label={t("calEndTime")} />{/if}
        </div>
      {/if}
      {#if zone}<p class="hint">{t("calZone", zone)}</p>{/if}
      {#if !ev.seriesId}
        <label class="fld"><span>{t("repeat")}</span>
          <select value={preset} disabled={ro} onchange={(e) => setRule(e.currentTarget.value as Preset)}>
            {#each PRESETS as p (p)}<option value={p}>{t(`calRep_${p}`)}</option>{/each}
            {#if preset === "custom"}<option value="custom">{ruleText}</option>{/if}
          </select>
        </label>
        {#if o.master.rrule}
          {#if preset !== "custom" && end.kind !== "never"}<p class="hint">{ruleText}</p>{/if}
          <label class="fld"><span>{t("repEnd")}</span>
            <select value={end.kind} disabled={ro} onchange={(e) => {
              const k = e.currentTarget.value;
              setRuleEnd(k === "until" ? { kind: "until", date: addDays(o.start.slice(0, 10), 30) } : k === "count" ? { kind: "count", n: 10 } : { kind: "never" });
            }}>
              <option value="never">{t("end_never")}</option><option value="until">{t("end_date")}</option><option value="count">{t("end_count")}</option>
            </select>
          </label>
          {#if end.kind === "until"}<input type="date" value={end.date} disabled={ro} aria-label={t("end_date")} onchange={(e) => setRuleEnd({ kind: "until", date: e.currentTarget.value })} />{/if}
          {#if end.kind === "count"}<input type="number" min="1" max="999" value={end.n} disabled={ro} aria-label={t("end_count")} onchange={(e) => setRuleEnd({ kind: "count", n: +e.currentTarget.value })} />{/if}
        {/if}
      {/if}
      {#if !o.allDay}
        <label class="fld"><span><Icon name="car" size={16} />{t("calTravel")}</span>
          <select value={ev.travelMin ?? 0} disabled={ro} onchange={(e) => edit({ travel_min: +e.currentTarget.value || null })}>
            {#each TRAVEL as m (m)}<option value={m}>{m ? t("alarmMinutes", String(m)) : t("calNone")}</option>{/each}
          </select>
        </label>
      {/if}
    </section>

    {#if !ev.busy}
      <section>
        <h3>{t("calWhere")}</h3>
        {#key ev.location}<input value={ev.location ?? ""} placeholder={t("calLocation")} aria-label={t("calLocation")} disabled={ro} maxlength="1000" onblur={(e) => text("location", e.currentTarget.value, ev.location)} />{/key}
        {#if ev.location}<a class="lnk" href={mapUrl(ev.location)} target="_blank" rel="noopener noreferrer"><Icon name="mappin" size={14} />{t("calOpenMap")}</a>{/if}
        <div class="row">
          {#key ev.conferenceUrl}<input value={ev.conferenceUrl ?? ""} placeholder={t("calConference")} aria-label={t("calConference")} disabled={ro} maxlength="2000" onblur={(e) => text("conference_url", e.currentTarget.value, ev.conferenceUrl)} />{/key}
          {#if safeUrl(ev.conferenceUrl)}<a class="btn primary sm" href={safeUrl(ev.conferenceUrl)} target="_blank" rel="noopener noreferrer"><Icon name="video" size={14} />{t("calJoin")}</a>{/if}
        </div>
        {#key ev.url}<input value={ev.url ?? ""} placeholder={t("calUrl")} aria-label={t("calUrl")} disabled={ro} maxlength="2000" onblur={(e) => text("url", e.currentTarget.value, ev.url)} />{/key}
      </section>

      <section>
        <h3>{t("calMyAlarms")}</h3>
        {#each alarms as a (a.id)}
          <div class="alarm">
            <select value={a.offset ?? 0} aria-label={t("calAlarm")} onchange={(e) => store.setAlarm(o.master.id, o.master.calendarId, a.id, { offset_min: +e.currentTarget.value })}>
              {#each (o.allDay ? ALLDAY_CHOICES : TIMED_CHOICES).includes(a.offset ?? 0) ? (o.allDay ? ALLDAY_CHOICES : TIMED_CHOICES) : [a.offset ?? 0, ...(o.allDay ? ALLDAY_CHOICES : TIMED_CHOICES)] as c (c)}
                <option value={c}>{alarmText(c, o.allDay)}</option>
              {/each}
            </select>
            <label class="chk"><input type="checkbox" checked={a.urgent} onchange={(e) => store.setAlarm(o.master.id, o.master.calendarId, a.id, { urgent: e.currentTarget.checked })} />{t("urgent")}</label>
            <button class="x" aria-label={t("calAlarmRemove")} onclick={() => store.setAlarm(o.master.id, o.master.calendarId, a.id, {}, true)}><Icon name="close" size={16} /></button>
          </div>
        {/each}
        {#if alarms.length < 5}
          <button class="add" onclick={() => store.setAlarm(o.master.id, o.master.calendarId, null, { offset_min: o.allDay ? -900 : -15 })}>+ {t("calAlarmAdd")}</button>
        {/if}
        {#if o.cal.shared}<p class="hint">{t("calAlarmsMine")}</p>{/if}
      </section>

      <section>
        <h3>{t("calMoreSection")}</h3>
        <label class="fld"><span>{t("calAvailability")}</span>
          <select value={ev.transparency} disabled={ro} onchange={(e) => edit({ transparency: e.currentTarget.value })}>
            <option value="busy">{t("calBusy")}</option><option value="free">{t("calFree")}</option>
          </select>
        </label>
        <label class="fld"><span>{t("calStatus")}</span>
          <select value={ev.status} disabled={ro} onchange={(e) => edit({ status: e.currentTarget.value })}>
            <option value="confirmed">{t("calConfirmed")}</option><option value="tentative">{t("calTentative")}</option>
          </select>
        </label>
        <label class="chk"><input type="checkbox" checked={ev.private} disabled={ro || !member || (ownCal?.role !== "owner" && ev.createdBy !== store.me?.id)} onchange={(e) => edit({ private: e.currentTarget.checked })} /><Icon name="lock" size={14} />{t("calPrivate")}</label>
        {#if !ro}
          <div class="sw" role="radiogroup" aria-label={t("calColor")}>
            <button class="swatch none" role="radio" aria-checked={!ev.color} aria-label={t("calColorOfCal")} style:--c={o.cal.color} onclick={() => edit({ color: null })}></button>
            {#each CAL_COLORS as c (c)}<button class="swatch" role="radio" aria-checked={ev.color === c} aria-label={c} style:--c={c} onclick={() => edit({ color: c })}></button>{/each}
          </div>
          {#if writable.length > 1 && member}
            <label class="fld"><span>{t("calCalendar")}</span>
              <select value={o.master.calendarId} onchange={(e) => store.moveEvent(o, e.currentTarget.value)}>
                {#each writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
              </select>
            </label>
          {/if}
        {/if}
      </section>

      <section>
        <h3>{t("notes")}</h3>
        {#key ev.notes}<textarea rows="4" value={ev.notes} disabled={ro} aria-label={t("notes")} maxlength="20000" onblur={(e) => text("notes", e.currentTarget.value, ev.notes)}></textarea>{/key}
      </section>
    {/if}

    {#if !ev.busy && (att?.attendees.length || guests.length || canInvite)}
      <section>
        <div class="h3row"><h3>{t("calAttendees")}</h3>
          {#if att?.attendees.length && !ro && !o.allDay}<button class="btn sm" onclick={() => (finding = true)}><Icon name="calsched" size={14} /> {t("bk_findTime")}</button>{/if}</div>
        {#if att?.organizer}
          <div class="mem"><span class="av" aria-hidden="true">{att.organizer.display_name.trim().charAt(0).toUpperCase()}</span>
            <span class="nm">{att.organizer.display_name}</span><span class="rl">{t("calOrganizer")}</span></div>
        {/if}
        {#each att?.attendees ?? [] as a (a.user_id)}
          <div class="mem"><span class="av" style:--c="#3f7d45" aria-hidden="true">{a.display_name.trim().charAt(0).toUpperCase()}</span>
            <span class="nm">{a.display_name}{#if a.user_id === store.me?.id}{" "}({t("you")}){/if}</span>
            <span class="rl resp {a.response}">{#if a.response === "accepted"}<Icon name="check" size={13} />{:else if a.response === "declined"}<Icon name="close" size={13} />{/if}{t(RESP_LABEL[a.response])}</span>
            {#if canInvite}<button class="x" aria-label={`${t("remove")}: ${a.display_name}`} onclick={() => store.uninvite(o, a.user_id)}><Icon name="close" size={16} /></button>{/if}
          </div>
        {/each}
        {#each guests as g (g.id)}
          <div class="mem"><span class="av" style:--c="#6b7280" aria-hidden="true"><Icon name="mail" size={14} /></span>
            <span class="nm">{g.name ?? g.email}<small>{g.name ? g.email : t("calGuestEmail")}</small></span>
            <span class="rl resp {g.response}">{#if g.response === "accepted"}<Icon name="check" size={13} />{:else if g.response === "declined"}<Icon name="close" size={13} />{/if}{t(RESP_LABEL[g.response])}</span>
            {#if canInvite}<button class="x" aria-label={`${t("remove")}: ${g.name ?? g.email}`} onclick={() => store.removeGuest(g)}><Icon name="close" size={16} /></button>{/if}
          </div>
        {/each}
        {#if canInvite}
          <label class="srch"><Icon name="search" size={16} />
            <input type="search" bind:value={q} placeholder={t("calInvitePeople")} aria-label={t("calInvitePeople")} maxlength="100" /></label>
          {#each found ?? [] as u (u.id)}
            <div class="mem"><span class="av" style:--c="#3f7d45" aria-hidden="true">{u.display_name.trim().charAt(0).toUpperCase()}</span><span class="nm">{u.display_name}</span>
              <button class="btn sm primary" onclick={() => { store.inviteToEvent(o, u.id); q = ""; }}>{t("invite")}</button></div>
          {:else}{#if found && !asEmail}<p class="hint">{t("noUsers")}</p>{/if}{/each}
          {#if asEmail}
            {#if store.invitations?.enabled}
              <div class="mem"><span class="av" style:--c="#6b7280" aria-hidden="true"><Icon name="mail" size={14} /></span><span class="nm">{asEmail}<small>{t("calGuestHint")}</small></span>
                <button class="btn sm primary" onclick={() => { store.inviteByEmail(o, asEmail!); q = ""; }}>{t("calInviteEmail")}</button></div>
            {:else if store.invitations}<p class="hint">{t("calGuestsOff")}</p>{/if}
          {/if}
          {#if att?.attendees.length}
            <label class="chk"><input type="checkbox" checked={o.master.attendeesEdit} onchange={(e) => store.applyCal([{ entity: "event", id: o.master.id, calendarId: o.master.calendarId, fields: { attendees_can_edit: e.currentTarget.checked } }])} />{t("calAttendeesEdit")}</label>
          {/if}
        {/if}
      </section>
    {/if}

    {#if !ev.busy && (!member || ro) && !o.invite && writable.length}
      <section>
        <label class="fld"><span><Icon name="copy" size={16} />{t("calCopyTo")}</span>
          <select value="" onchange={(e) => { const v = e.currentTarget.value; e.currentTarget.value = ""; if (v) store.copyOcc(o, v); }}>
            <option value="">{t("calChooseCal")}</option>
            {#each writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select></label>
      </section>
    {/if}

    {#if !ev.busy}
      <section>
        <h3>{t("calTasksSection")}</h3>
        {#each linked as x (x.id)}
          <button class="lt" onclick={() => { store.calSel = null; store.selectedId = x.id; }}>
            <span class="ck" class:done={!!x.completedAt} aria-hidden="true"></span><span>{x.title || t("untitled")}</span><small>{store.lists.find((l) => l.id === x.listId)?.name}</small></button>
        {/each}
        {#if store.lists.length}
          <label class="fld"><span><Icon name="checkbox" size={16} />{t("calToTask")}</span>
            <select value="" onchange={(e) => { const v = e.currentTarget.value; e.currentTarget.value = ""; if (v) store.convertEventToTask(o, v); }}>
              <option value="">{t("calChooseList")}</option>
              {#each store.lists as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
            </select></label>
        {/if}
      </section>
    {/if}

    {#if !ro && member}<button class="btn danger del" onclick={() => store.deleteOcc(o)}><Icon name="trash" size={16} />{t("calDeleteEvent")}</button>{/if}
  </aside>
{/if}

<style>
  .h3row{display:flex;align-items:center;justify-content:space-between;gap:0.5rem}
  .h3row .btn{display:inline-flex;align-items:center;gap:0.25rem}
  .detail{border-left:1px solid var(--line);background:var(--side);padding:1rem 1rem 1.75rem;display:flex;flex-direction:column;gap:0.25rem;overflow:auto;min-height:0}
  .detail > :global(*){flex:none}
  .top{display:flex;align-items:center;gap:0.5rem}
  .dot{width:0.75rem;height:0.75rem;border-radius:4px;background:var(--ec);flex:none}
  h2,.ttl{font-size:1.25rem;font-weight:700;letter-spacing:-.02em;flex:1;min-width:0}
  .ttl{border:0;background:transparent;padding:0.125rem 0}
  .x{width:2rem;height:2rem;display:grid;place-items:center;border-radius:8px;color:var(--muted);flex:none}
  @media (hover:hover) and (pointer:fine){.x:hover{background:var(--fill)}}
  .cal{font-size:0.8125rem;color:var(--muted);margin:0 0 0.5rem 1.25rem}
  section{display:grid;gap:0.5rem;padding:0.75rem 0;border-top:1px solid var(--line)}
  h3{font-size:0.75rem;font-weight:600;color:var(--muted);text-transform:none}
  .tm{display:grid;grid-template-columns:auto 1fr auto;gap:0.375rem 0.5rem;align-items:center;font-size:0.8125rem}
  .tm span{color:var(--muted)}
  .tm input[type=date]:last-child,.tm input[type=date]:nth-last-child(1){grid-column:span 2}
  .fld{display:grid;grid-template-columns:7.5rem 1fr;align-items:center;gap:0.5rem;font-size:0.8125rem}
  .fld span{color:var(--muted);display:flex;align-items:center;gap:0.375rem}
  .chk{display:flex;align-items:center;gap:0.5rem;font-size:0.8125rem}
  .chk input{padding:0}
  .hint{font-size:0.75rem;color:var(--muted)}
  .row{display:flex;gap:0.5rem;align-items:center}
  .row input{flex:1}
  .lnk{display:inline-flex;align-items:center;gap:0.25rem;color:var(--accent);font-size:0.8125rem;font-weight:600;text-decoration:none;width:fit-content}
  .btn.sm{display:inline-flex;align-items:center;gap:0.25rem;text-decoration:none}
  .alarm{display:flex;gap:0.5rem;align-items:center}
  .alarm select{flex:1}
  .add{color:var(--accent);font-weight:600;font-size:0.8125rem;text-align:left;width:fit-content}
  .sw{display:flex;gap:0.375rem;flex-wrap:wrap}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.none{background:transparent;box-shadow:inset 0 0 0 2px var(--c)}
  .swatch[aria-checked=true]{box-shadow:0 0 0 2px var(--side),0 0 0 4px var(--c)}
  textarea{resize:vertical;font-size:0.875rem}
  .lt{display:flex;align-items:center;gap:0.5rem;font-size:0.875rem;text-align:left;padding:0.25rem 0;min-width:0}
  .lt span:not(.ck){flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .lt small{color:var(--muted);font-size:0.75rem}
  .lt .ck{width:14px;height:14px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--muted);flex:none}
  .lt .ck.done{background:var(--muted)}
  .del{display:inline-flex;align-items:center;gap:0.375rem;margin-top:0.75rem;width:fit-content}
  .mem{display:flex;align-items:center;gap:0.625rem;min-height:2.25rem;font-size:0.875rem}
  .av{width:1.75rem;height:1.75rem;border-radius:50%;background:var(--c,var(--accent));color:#fff;display:grid;place-items:center;font-size:0.75rem;font-weight:700;flex:none}
  .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .nm small{display:block;font-size:.75rem;color:var(--muted);overflow:hidden;text-overflow:ellipsis}
  .rl{font-size:0.75rem;color:var(--muted);display:inline-flex;align-items:center;gap:0.1875rem}
  .resp.accepted{color:var(--ok,#1b8a3d)}
  .srch{display:flex;align-items:center;gap:0.375rem;background:var(--bg);border-radius:8px;padding:0 0.5rem;color:var(--muted)}
  .srch input{border:0;background:none;padding:0.5rem 0;flex:1;min-width:0}
  .seg{display:flex;padding:2px;border-radius:10px;background:var(--fill);font-size:0.8125rem;font-weight:600}
  .seg button{flex:1;padding:0.375rem 0.5rem;border-radius:8px;color:var(--muted);transition:background-color 140ms ease,color 140ms ease}
  .seg button.on{background:var(--bg);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
  @media print{.detail{display:none}}
</style>
