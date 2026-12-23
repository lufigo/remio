<script lang="ts">
  import { addDays, CAL_COLORS, findOcc, localDate, localMs, presetRule, ruleEnd, rulePreset, viewerTz, wallIn, withEnd, type Preset, type RuleEnd } from "../../lib/calendar";
  import { describeRule } from "../../lib/calcore";
  import { i18n, t } from "../../lib/i18n.svelte";
  import { overridesOf } from "../../lib/series";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import { ALLDAY_CHOICES, alarmText, TIMED_CHOICES } from "./alarms";
  import { attendeesOf, RESP_LABEL, selectedEvent } from "./event.svelte";

  /**
   * Editing an event (design "Úprava"): a draft that Hotovo writes and Zrušit throws away. A series asks for the scope
   * then (D-103). Invitations are the exception, they go out as soon as they are made.
   */
  const sel = selectedEvent();
  const people = attendeesOf(sel);
  const o = $derived(sel.o);
  const ev = $derived(o?.ev);
  const ro = $derived(sel.ro);
  const att = $derived(people.value);

  function draftOf() {
    const x = sel.o!;
    const s = x.allDay ? x.start : wallIn(x.startMs, null), e = x.allDay ? addDays(x.end, -1) : wallIn(x.endMs, null);
    const end: RuleEnd = ruleEnd(x.master.rrule);
    return {
      title: x.ev.title, location: x.ev.location ?? "", conference_url: x.ev.conferenceUrl ?? "", url: x.ev.url ?? "", notes: x.ev.notes,
      allDay: x.allDay, sDate: s.slice(0, 10), sTime: s.slice(11, 16) || "09:00", eDate: e.slice(0, 10), eTime: e.slice(11, 16) || "10:00",
      preset: rulePreset(x.master.rrule) as Preset, end: end.kind as RuleEnd["kind"], until: end.kind === "until" ? end.date : addDays(x.start.slice(0, 10), 30), count: end.kind === "count" ? end.n : 10,
      calendarId: x.master.calendarId, travel: x.ev.travelMin ?? 0, transparency: x.ev.transparency, status: x.ev.status, private: x.ev.private, color: x.ev.color,
      alarms: store.alarmsOf(x.master.id).map((a) => ({ id: a.id as string | null, offset: a.offset ?? 0, urgent: a.urgent })),
    };
  }
  // one draft per mounted editor: the pane is keyed by the event, so another event gets a new one
  const first = sel.o ? draftOf() : null;
  let d = $state(first ? structuredClone(first) : null);

  const ruleText = $derived.by(() => { try { return o?.master.rrule ? describeRule(o.master.rrule, o.master.start, o.master.startTz, i18n.lang) : ""; } catch { return o?.master.rrule ?? ""; } });
  const writable = $derived(store.calendars.filter((c) => store.canEdit(c.id)));
  const PRESETS: Preset[] = ["none", "daily", "weekdays", "weekly", "biweekly", "monthly", "yearly"];
  const TRAVEL = [0, 15, 30, 45, 60, 90, 120];
  const startMs = () => localMs(d!.allDay ? d!.sDate : `${d!.sDate}T${d!.sTime}`);
  const endMs = () => localMs(d!.allDay ? d!.eDate : `${d!.eDate}T${d!.eTime}`);
  const valid = $derived(!!d && !Number.isNaN(startMs()) && !Number.isNaN(endMs()) && endMs() >= startMs());
  // the alerts of the other kind (timed or all-day), so switching back loses nothing
  let otherAlarms: NonNullable<typeof d>["alarms"] | null = null;
  /**
   * Offsets of a timed event mean nothing on an all-day one (and back): the calendar's defaults of the new kind
   * replace them, alerts that were removed stay removed.
   */
  function setAllDay(allDay: boolean) {
    if (!d || d.allDay === allDay) return;
    const defaults = store.calendars.find((c) => c.id === d!.calendarId)?.defaultAlarms;
    const old = (allDay ? defaults?.timed : defaults?.all_day) ?? [], fresh = (allDay ? defaults?.all_day : defaults?.timed) ?? [];
    const next = otherAlarms ?? (!d.alarms.length && old.length ? [] : fresh.map((offset) => ({ id: null as string | null, offset, urgent: false })));
    otherAlarms = $state.snapshot(d.alarms);
    d.alarms = next;
    d.allDay = allDay;
  }
  /** Moving the start keeps the length. */
  function setStart(date: string, time: string) {
    if (!d || !date || !time) return;
    const len = endMs() - startMs();
    d.sDate = date; d.sTime = time;
    if (Number.isNaN(len) || len < 0) return;
    if (d.allDay) d.eDate = addDays(date, Math.round(len / 86400000));
    else { const e = wallIn(startMs() + len, null); d.eDate = e.slice(0, 10); d.eTime = e.slice(11, 16); }
  }

  /** The fields that differ from what the editor opened with, in the event's own zone. */
  function patchOf() {
    const x = o!, a = first!, b = d!;
    const p: Record<string, unknown> = {};
    const text = (name: "title" | "location" | "conference_url" | "url" | "notes") => {
      const v = b[name].trim();
      if (v !== a[name].trim()) p[name] = name === "title" || name === "notes" ? v : v || null;
    };
    text("title"); text("location"); text("conference_url"); text("url"); text("notes");
    if (b.allDay !== a.allDay || b.sDate !== a.sDate || b.eDate !== a.eDate || (!b.allDay && (b.sTime !== a.sTime || b.eTime !== a.eTime))) {
      if (b.allDay) Object.assign(p, { start: b.sDate, end: addDays(b.eDate, 1), ...(a.allDay ? {} : { start_tz: null, end_tz: null }) });
      else if (a.allDay) { const tz = viewerTz(); Object.assign(p, { start: wallIn(startMs(), tz), start_tz: tz, end: wallIn(endMs(), tz), end_tz: tz }); }
      else Object.assign(p, { start: wallIn(startMs(), x.startTz), end: wallIn(endMs(), x.endTz) });
    }
    if (b.travel !== a.travel) p.travel_min = b.travel || null;
    if (b.transparency !== a.transparency) p.transparency = b.transparency;
    if (b.status !== a.status) p.status = b.status;
    if (b.private !== a.private) p.private = b.private;
    if (b.color !== a.color) p.color = b.color;
    return p;
  }

  function save() {
    if (!o || !d || !first || !valid) return;
    const x = o, b = d, a = first, patch = ro ? {} : patchOf();
    // alarms are personal, so they save for read-only events too
    for (const old of a.alarms) if (!b.alarms.some((n) => n.id === old.id)) store.setAlarm(x.master.id, x.master.calendarId, old.id, {}, true);
    for (const n of b.alarms) {
      const old = a.alarms.find((q) => q.id === n.id);
      if (!n.id) store.setAlarm(x.master.id, x.master.calendarId, null, { offset_min: n.offset, urgent: n.urgent });
      else if (old && (old.offset !== n.offset || old.urgent !== n.urgent)) store.setAlarm(x.master.id, x.master.calendarId, n.id, { offset_min: n.offset, urgent: n.urgent });
    }
    if (!ro) {
      const wasSeries = x.recurring;
      if (b.calendarId !== a.calendarId) store.moveEvent(x, b.calendarId);
      const ruleChanged = !x.ev.seriesId && (b.preset !== a.preset || b.end !== a.end || (b.end === "until" && b.until !== a.until) || (b.end === "count" && b.count !== a.count));
      const cur = () => findOcc(store.recs.event, store.calMap, store.calSel!.id, store.calSel!.rid, store.invitedAll);
      // the rule belongs to the whole series, so it changes the master without asking
      if (ruleChanged) {
        const m = cur()?.master;
        if (m) {
          const start = typeof patch.start === "string" ? patch.start : m.start, tz = "start_tz" in patch ? (patch.start_tz as string | null) : m.startTz;
          let rule = b.preset === a.preset ? m.rrule : presetRule(b.preset, start, m.rrule);
          if (rule) rule = withEnd(rule, b.end === "until" ? { kind: "until", date: b.until } : b.end === "count" ? { kind: "count", n: b.count } : { kind: "never" }, start, tz);
          // without a rule the changed occurrences have nothing to belong to: they go with it
          const gone = rule ? [] : overridesOf(store.recs.event, m.id).map((q) => ({ entity: "event" as const, id: q.id, calendarId: m.calendarId, fields: {}, deleted: true }));
          store.applyCal([{ entity: "event", id: m.id, calendarId: m.calendarId, fields: { rrule: rule, ...(rule ? {} : { exdates: [], rdates: [] }) } }, ...gone]);
          store.calSel = { id: m.id, rid: rule ? (x.recurrenceId ?? m.start) : null };
          store.calEditing = true;
        }
      }
      const now = cur();
      if (now && Object.keys(patch).length) store.editOcc(now, patch, ruleChanged && !wasSeries && now.recurring ? "all" : undefined);
    }
    store.calEditing = false;
  }
  const cancel = () => { store.calEditing = false; };

  // people (D-091, D-107)
  const canInvite = $derived(!!o && sel.member && !ro && sel.cal?.kind === "local");
  const guests = $derived(o && !o.ev.busy ? store.guestsOf(o.master.id) : []);
  $effect(() => { if (canInvite && !store.invitations) void store.loadInvitations(); });
  let q = $state("");
  let found = $state<{ id: string; display_name: string }[] | null>(null);
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const asEmail = $derived(EMAIL.test(q.trim()) && !guests.some((g) => g.email === q.trim().toLowerCase()) ? q.trim() : null);
  $effect(() => {
    const v = q.trim();
    if (v.length < 2) { found = null; return; }
    const h = setTimeout(async () => {
      try { const r = await store.searchUsers(v); if (v === q.trim()) found = r.filter((u) => u.id !== store.me?.id && !att?.attendees.some((a) => a.user_id === u.id)); } catch { found = []; }
    }, 250);
    return () => clearTimeout(h);
  });
  const initial = (n: string) => n.trim().charAt(0).toUpperCase() || "?";
  let ttl = $state<HTMLInputElement>();
  $effect(() => { if (ttl && !first?.title) ttl.focus(); });
</script>

<svelte:window onkeydown={(e) => {
  if (e.key === "Escape" && !store.calAsk && !store.globalSearch) { e.stopImmediatePropagation(); cancel(); }
  else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
}} />

{#if o && ev && d}
  <form class="ed" onsubmit={(e) => { e.preventDefault(); save(); }} style:--ec={d.color ?? sel.cal?.color ?? o.cal.color}>
    <div class="bar"><b>{t("calEditEvent")}</b>
      <button type="button" class="pill" onclick={cancel}>{t("cancel")}</button>
      <button type="submit" class="pill primary" disabled={!valid}>{t("calDone")}</button></div>

    <div class="head">
      {#if ro}<h2>{ev.title || t("untitled")}</h2>
      {:else}<input class="ttl" bind:this={ttl} bind:value={d.title} placeholder={t("calNewEvent")} aria-label={t("title")} maxlength="1000" />{/if}
    </div>

    <div class="card">
      <label class="fld"><span>{t("calLocation")}</span><input class="v" bind:value={d.location} disabled={ro} maxlength="1000" /></label>
      <label class="fld"><span>{t("calVideo")}</span><input class="v" bind:value={d.conference_url} disabled={ro} maxlength="2000" inputmode="url" placeholder="https://…" /></label>
      <label class="fld"><span>{t("calUrl")}</span><input class="v" bind:value={d.url} disabled={ro} maxlength="2000" inputmode="url" /></label>
    </div>

    <div class="card">
      <label class="fld"><span>{t("calAllDay")}</span><input class="sw" type="checkbox" role="switch" checked={d.allDay} onchange={(e) => setAllDay(e.currentTarget.checked)} disabled={ro} /></label>
      <div class="fld"><span>{t("calStarts")}</span>
        <span class="v">
          <input type="date" value={d.sDate} disabled={ro} aria-label={t("calStartDate")} onchange={(e) => setStart(e.currentTarget.value, d!.sTime)} />
          {#if !d.allDay}<input type="time" step="300" value={d.sTime} disabled={ro} aria-label={t("calStartTime")} onchange={(e) => setStart(d!.sDate, e.currentTarget.value)} />{/if}
        </span></div>
      <div class="fld"><span>{t("calEnds")}</span>
        <span class="v" class:bad={!valid}>
          <input type="date" bind:value={d.eDate} min={d.sDate} disabled={ro} aria-label={t("calEndDate")} aria-invalid={!valid} />
          {#if !d.allDay}<input type="time" step="300" bind:value={d.eTime} disabled={ro} aria-label={t("calEndTime")} aria-invalid={!valid} />{/if}
        </span></div>
      {#if !ev.seriesId}
        <label class="fld"><span>{t("repeat")}</span>
          <select class="v" bind:value={d.preset} disabled={ro}>
            {#each PRESETS as p (p)}<option value={p}>{t(`calRep_${p}`)}</option>{/each}
            {#if first!.preset === "custom"}<option value="custom">{ruleText}</option>{/if}
          </select></label>
        {#if d.preset !== "none"}
          <label class="fld"><span>{t("repEnd")}</span>
            <span class="v">
              <select bind:value={d.end} disabled={ro}>
                <option value="never">{t("end_never")}</option><option value="until">{t("end_date")}</option><option value="count">{t("end_count")}</option>
              </select>
              {#if d.end === "until"}<input type="date" bind:value={d.until} disabled={ro} aria-label={t("end_date")} />{/if}
              {#if d.end === "count"}<input class="num" type="number" min="1" max="999" bind:value={d.count} disabled={ro} aria-label={t("end_count")} />{/if}
            </span></label>
        {/if}
      {/if}
    </div>

    <div class="card">
      {#if sel.member && writable.length}
        <label class="fld"><span>{t("calCalendar")}</span>
          <select class="v" bind:value={d.calendarId} disabled={ro}>
            {#each ro ? [sel.cal!] : writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select></label>
      {/if}
      {#each d.alarms as a, i (a.id ?? `new${i}`)}
        <div class="fld"><span>{t("calAlarm")}</span>
          <span class="v">
            <select bind:value={a.offset} aria-label={t("calAlarm")}>
              {#each (d.allDay ? ALLDAY_CHOICES : TIMED_CHOICES).includes(a.offset) ? (d.allDay ? ALLDAY_CHOICES : TIMED_CHOICES) : [a.offset, ...(d.allDay ? ALLDAY_CHOICES : TIMED_CHOICES)] as c (c)}
                <option value={c}>{alarmText(c, d.allDay)}</option>
              {/each}
            </select>
            <button type="button" class="tog" class:on={a.urgent} aria-pressed={a.urgent} aria-label={t("urgent")} title={t("urgent")} onclick={() => (a.urgent = !a.urgent)}><Icon name="alarm" size={15} /></button>
            <button type="button" class="tog" aria-label={t("calAlarmRemove")} onclick={() => d!.alarms.splice(i, 1)}><Icon name="close" size={15} /></button>
          </span></div>
      {/each}
      {#if d.alarms.length < 5}
        <button type="button" class="fld add" onclick={() => d!.alarms.push({ id: null, offset: d!.allDay ? -900 : -15, urgent: false })}><Icon name="plus" size={15} />{t("calAlarmAdd")}</button>
      {/if}
      {#if !d.allDay}
        <label class="fld"><span>{t("calTravel")}</span>
          <select class="v" bind:value={d.travel} disabled={ro}>{#each TRAVEL as m (m)}<option value={m}>{m ? t("alarmMinutes", String(m)) : t("calNone")}</option>{/each}</select></label>
      {/if}
    </div>
    {#if sel.cal?.shared}<p class="hint">{t("calAlarmsMine")}</p>{/if}

    {#if att?.organizer && o.invite}<p class="hint">{t("calInvitedBy", att.organizer.display_name)}{#if !o.master.attendeesEdit}. {t("calInviteReadOnly")}{/if}</p>{/if}
    {#if att?.attendees.length || guests.length || canInvite}
      <h3>{t("calAttendees")}</h3>
      <div class="card">
        {#each att?.attendees ?? [] as a (a.user_id)}
          <div class="fld"><span class="av sm" style:--c="#3f7d45" aria-hidden="true">{initial(a.display_name)}</span>
            <span class="nm">{a.display_name}</span><span class="rl">{t(RESP_LABEL[a.response])}</span>
            {#if canInvite}<button type="button" class="tog" aria-label={`${t("remove")}: ${a.display_name}`} onclick={() => store.uninvite(o, a.user_id)}><Icon name="close" size={15} /></button>{/if}</div>
        {/each}
        {#each guests as g (g.id)}
          <div class="fld"><span class="av sm" style:--c="#6b7280" aria-hidden="true"><Icon name="mail" size={11} /></span>
            <span class="nm">{g.name ?? g.email}<small>{g.name ? g.email : t("calGuestEmail")}</small></span><span class="rl">{t(RESP_LABEL[g.response])}</span>
            {#if canInvite}<button type="button" class="tog" aria-label={`${t("remove")}: ${g.name ?? g.email}`} onclick={() => store.removeGuest(g)}><Icon name="close" size={15} /></button>{/if}</div>
        {/each}
        {#if canInvite}
          <label class="fld add"><Icon name="group" size={15} />
            <input type="search" bind:value={q} placeholder={t("calInvitePeople")} aria-label={t("calInvitePeople")} maxlength="100" onkeydown={(e) => { if (e.key === "Enter") e.preventDefault(); }} /></label>
          {#each found ?? [] as u (u.id)}
            <div class="fld"><span class="av sm" style:--c="#3f7d45" aria-hidden="true">{initial(u.display_name)}</span><span class="nm">{u.display_name}</span>
              <button type="button" class="btn sm primary" onclick={() => { store.inviteToEvent(o, u.id); q = ""; }}>{t("invite")}</button></div>
          {/each}
          {#if asEmail && store.invitations?.enabled}
            <div class="fld"><span class="av sm" style:--c="#6b7280" aria-hidden="true"><Icon name="mail" size={11} /></span><span class="nm">{asEmail}<small>{t("calGuestHint")}</small></span>
              <button type="button" class="btn sm primary" onclick={() => { store.inviteByEmail(o, asEmail!); q = ""; }}>{t("calInviteEmail")}</button></div>
          {/if}
          {#if att?.attendees.length}
            <label class="fld"><span class="nm">{t("calAttendeesEdit")}</span><input class="sw" type="checkbox" role="switch" checked={o.master.attendeesEdit} onchange={(e) => store.applyCal([{ entity: "event", id: o.master.id, calendarId: o.master.calendarId, fields: { attendees_can_edit: e.currentTarget.checked } }])} /></label>
          {/if}
        {/if}
      </div>
      {#if canInvite}
        {#if found && !found.length && !asEmail}<p class="hint">{t("noUsers")}</p>{/if}
        {#if asEmail && store.invitations && !store.invitations.enabled}<p class="hint">{t("calGuestsOff")}</p>{/if}
        <p class="hint">{t("calInvitesNow")}</p>
      {/if}
    {/if}

    <div class="card">
      <label class="fld"><span>{t("calAvailability")}</span>
        <select class="v" bind:value={d.transparency} disabled={ro}><option value="busy">{t("calBusy")}</option><option value="free">{t("calFree")}</option></select></label>
      <label class="fld"><span>{t("calStatus")}</span>
        <select class="v" bind:value={d.status} disabled={ro}><option value="confirmed">{t("calConfirmed")}</option><option value="tentative">{t("calTentative")}</option>{#if d.status === "cancelled"}<option value="cancelled">{t("bk_cancelled")}</option>{/if}</select></label>
      <label class="fld"><span>{t("calPrivate")}</span><input class="sw" type="checkbox" role="switch" bind:checked={d.private} disabled={ro || !sel.member || (sel.cal?.role !== "owner" && ev.createdBy !== store.me?.id)} /></label>
      {#if !ro}
        <div class="fld"><span>{t("calColor")}</span>
          <span class="v colors" role="radiogroup" aria-label={t("calColor")}>
            <button type="button" class="swatch none" role="radio" aria-checked={!d.color} aria-label={t("calColorOfCal")} style:--c={sel.cal?.color ?? o.cal.color} onclick={() => (d!.color = null)}></button>
            {#each CAL_COLORS as c (c)}<button type="button" class="swatch" role="radio" aria-checked={d.color === c} aria-label={c} style:--c={c} onclick={() => (d!.color = c)}></button>{/each}
          </span></div>
      {/if}
    </div>

    <div class="card">
      <textarea rows="4" bind:value={d.notes} disabled={ro} placeholder={t("notes")} aria-label={t("notes")} maxlength="20000"></textarea>
    </div>

    {#if !ro && sel.member}<div class="card"><button type="button" class="fld del" onclick={() => store.deleteOcc(o)}><Icon name="trash" size={15} />{t("calDeleteEvent")}</button></div>{/if}
  </form>
{/if}

<style>
  .ed{display:flex;flex-direction:column;gap:0.625rem;font-size:0.8125rem}
  .bar{display:flex;align-items:center;gap:0.5rem}
  .bar b{flex:1;font-size:0.875rem}
  .pill{border:1px solid var(--line);border-radius:99px;background:var(--bg);padding:0.25rem 0.75rem;font-weight:600}
  .pill.primary{background:var(--accent);border-color:transparent;color:#fff}
  .pill:disabled{opacity:.5;cursor:default}
  .head{border-left:3px solid var(--ec);border-radius:2px;padding-left:0.625rem}
  h2,.ttl{font-size:1.0625rem;font-weight:700;letter-spacing:-.02em;width:100%}
  .ttl{border:0;background:transparent;padding:0.125rem 0;border-radius:0}
  h3{font-size:0.6875rem;font-weight:600;color:var(--muted);margin:0 0.25rem -0.25rem}
  .card{background:var(--bg);border:1px solid var(--line);border-radius:10px;overflow:hidden;flex:none}
  .fld{display:flex;align-items:center;gap:0.625rem;min-height:2.375rem;padding:0.25rem 0.625rem;width:100%;text-align:left}
  .fld+:global(.fld){border-top:1px solid var(--line)}
  .fld>span:first-child:not(.av):not(.nm){color:var(--muted);flex:none;min-width:4.5rem}
  .v{margin-left:auto;display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:0.25rem;min-width:0}
  input.v{flex:1;text-align:right;border:0;background:transparent;padding:0.25rem 0}
  select.v{display:block;max-width:12rem;border:0;background-color:transparent;text-align:right;text-align-last:right}
  .v input[type=date],.v input[type=time],.v select,.v .num{background-color:var(--fill);border:0;border-radius:7px;padding:0.1875rem 0.375rem}
  select.v{background-color:transparent}
  .v.bad input{color:var(--red)}
  .num{width:4.5rem}
  .sw{appearance:none;-webkit-appearance:none;margin-left:auto;width:38px;height:22px;border-radius:99px;background:var(--fill);border:0;padding:0;position:relative;flex:none;cursor:pointer;box-shadow:inset 0 0 0 1px var(--line)}
  .sw::after{content:"";position:absolute;left:2px;top:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform 180ms var(--ease-out)}
  .sw:checked{background:var(--accent)}
  .sw:checked::after{transform:translateX(16px)}
  .sw:disabled{opacity:.4;cursor:default}
  .add{color:var(--accent);font-weight:600}
  .add input{flex:1;border:0;background:transparent;padding:0.25rem 0;font-weight:400;color:var(--ink)}
  .del{color:var(--red);font-weight:600}
  .tog{width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:7px;color:var(--muted);flex:none}
  .tog.on{background:color-mix(in srgb,var(--orange) 16%,var(--bg));color:var(--orange)}
  .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .nm small{display:block;color:var(--muted);font-size:0.75rem;overflow:hidden;text-overflow:ellipsis}
  .rl{color:var(--muted);font-size:0.75rem}
  .colors{gap:0.3125rem}
  .swatch{width:20px;height:20px;border-radius:50%;background:var(--c)}
  .swatch.none{background:transparent;box-shadow:inset 0 0 0 2px var(--c)}
  .swatch[aria-checked=true]{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--c)}
  textarea{width:100%;border:0;resize:vertical;padding:0.5rem 0.625rem;display:block;background:transparent}
  .hint{font-size:0.75rem;color:var(--muted);margin:-0.25rem 0.25rem 0}
  @media (pointer:coarse){.pill,.fld{min-height:2.75rem}.tog{width:2.75rem;height:2.75rem}}
</style>
