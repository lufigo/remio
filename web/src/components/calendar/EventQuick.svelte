<script lang="ts">
  import { onMount } from "svelte";
  import { addDays, localMs, newEventFields, wallIn } from "../../lib/calendar";
  import { fmtDayLong, fmtRange, fmtTime } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { exit } from "../../lib/motion";
  import { store } from "../../lib/store.svelte";
  import { alarmText } from "./alarms";
  import Icon from "../Icon.svelte";

  /** The quick popover of a new event (WebKalNova): grows from the drawn event and points at it (D-103). */
  const d = $derived(store.calDraft!);
  const writable = $derived(store.calendars.filter((c) => store.canEdit(c.id)));
  const cal = $derived(store.calMap.get(d.calendarId));
  let el = $state<HTMLElement>();
  const W = 352;
  let place = $state(false);
  let location = $state(""), video = $state("");
  const pos = $derived.by(() => {
    if (d.x === undefined || d.y === undefined) return { left: innerWidth - W - 24, top: 72, side: "none" as const };
    const right = d.x + 12 + W < innerWidth - 8;
    return { left: right ? d.x + 12 : Math.max(8, (d.xl ?? d.x) - W - 12), top: Math.max(8, Math.min(innerHeight - 280, d.y - 40)), side: right ? ("left" as const) : ("right" as const) };
  });
  const when = $derived(d.allDay
    ? (addDays(d.end, -1) > d.start ? `${fmtDayLong(d.start)} – ${fmtDayLong(addDays(d.end, -1))}` : `${fmtDayLong(d.start)} · ${t("calAllDay")}`)
    : d.start.slice(0, 10) === d.end.slice(0, 10) ? `${fmtDayLong(d.start.slice(0, 10))} · ${fmtRange(localMs(d.start), localMs(d.end))}`
    : `${fmtDayLong(d.start.slice(0, 10))} ${fmtTime(localMs(d.start))} – ${fmtDayLong(d.end.slice(0, 10))} ${fmtTime(localMs(d.end))}`);
  const alarms = $derived(cal ? (d.allDay ? cal.defaultAlarms.all_day : cal.defaultAlarms.timed) : []);

  /** The times typed in the card; moving the start keeps the length. */
  function setStart(date: string, time: string) {
    const x = store.calDraft;
    if (!x || !date || !time) return;
    const len = localMs(x.end) - localMs(x.start), s = localMs(`${date}T${time}`);
    store.calDraft = { ...x, start: wallIn(s, null), end: wallIn(s + len, null) };
  }
  function setEnd(time: string) {
    const x = store.calDraft;
    if (!x || !time) return;
    let e = localMs(`${x.start.slice(0, 10)}T${time}`);
    if (e < localMs(x.start)) e += 86400000; // past midnight
    store.calDraft = { ...x, end: wallIn(e, null) };
  }
  function add(more: boolean) {
    const fields = { ...newEventFields({ title: d.title.trim(), start: d.start, end: d.end, allDay: d.allDay }),
      ...(location.trim() ? { location: location.trim() } : {}), ...(video.trim() ? { conference_url: video.trim() } : {}) };
    const id = store.createEvent(d.calendarId, fields);
    store.calDraft = null;
    if (more || !d.title.trim()) { store.calSel = { id, rid: null }; store.calEditing = true; }
  }
  let ttl = $state<HTMLInputElement>();
  // the pointer that drew the event still holds the focus when this mounts, so focus the title a frame later
  onMount(() => { const f = requestAnimationFrame(() => ttl?.focus()); return () => cancelAnimationFrame(f); });
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); store.calDraft = null; }
  }
</script>

<svelte:window onpointerdown={(e) => { if (el && !el.contains(e.target as Node) && !(e.target as HTMLElement).closest(".cols,.ad,.kmc,.new")) store.calDraft = null; }} />

<div class="pop {pos.side}" bind:this={el} style:left="{pos.left}px" style:top="{pos.top}px" role="dialog" aria-label={t("calNewEvent")} tabindex="-1" onkeydown={keys} out:exit={{ scale: 0.97, duration: 100 }}>
  <form onsubmit={(e) => { e.preventDefault(); add(false); }}>
    <input class="ttl" bind:this={ttl} bind:value={store.calDraft!.title} placeholder={t("calNewEvent")} aria-label={t("title")} maxlength="1000" />
    <div class="card">
      <div class="line">
        {#if d.allDay || d.start.slice(0, 10) !== d.end.slice(0, 10)}<span class="grow">{when}</span>
        {:else}
          <input class="chip" type="date" value={d.start.slice(0, 10)} aria-label={t("calStartDate")} onchange={(e) => setStart(e.currentTarget.value, d.start.slice(11, 16))} />
          <span class="times">
            <input class="chip" type="time" step="300" value={d.start.slice(11, 16)} aria-label={t("calStartTime")} onchange={(e) => setStart(d.start.slice(0, 10), e.currentTarget.value)} />
            <input class="chip" type="time" step="300" value={d.end.slice(11, 16)} aria-label={t("calEndTime")} onchange={(e) => setEnd(e.currentTarget.value)} />
          </span>
        {/if}
      </div>
      <label class="line"><span class="dot" style:background={cal?.color}></span><span class="grow">{t("calCalendar")}</span>
        <select bind:value={store.calDraft!.calendarId} aria-label={t("calCalendar")}>
          {#each writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </select></label>
      {#if place}
        <label class="line"><Icon name="mappin" size={14} /><input class="txt" bind:value={location} placeholder={t("calLocation")} aria-label={t("calLocation")} maxlength="1000" /></label>
        <label class="line"><Icon name="video" size={14} /><input class="txt" bind:value={video} placeholder={t("calConference")} aria-label={t("calConference")} maxlength="2000" inputmode="url" /></label>
      {:else}
        <button type="button" class="line addp" onclick={() => (place = true)}><Icon name="mappin" size={14} />{t("calAddPlace")}</button>
      {/if}
    </div>
    {#if alarms.length}<p class="hint">{alarms.map((a) => alarmText(a, d.allDay)).join(", ")} · {t("calDefaultOfCal")}</p>{/if}
    <div class="acts">
      <button type="button" class="btn" onclick={() => add(true)}>{t("calMoreOptions")}</button>
      <button type="submit" class="btn primary">{t("calAdd")}</button>
    </div>
  </form>
</div>

<style>
  .pop{position:fixed;z-index:15;width:22rem;max-width:calc(100vw - 16px);background:var(--side);border-radius:14px;padding:0.875rem;box-shadow:0 12px 32px rgba(0,0,0,.18),0 0 0 1px rgba(0,0,0,.06);
    transition:opacity 150ms var(--ease-out),transform 150ms var(--ease-out)}
  .pop.left{transform-origin:left 2.5rem}
  .pop.right{transform-origin:right 2.5rem}
  .pop.none{transform-origin:top right}
  @starting-style{.pop{opacity:0;transform:scale(.96)}}
  @media (prefers-reduced-motion:reduce){@starting-style{.pop{transform:none}}}
  /* the arrow towards the drawn event */
  .pop.left::before,.pop.right::before{content:"";position:absolute;top:2.25rem;width:12px;height:12px;background:var(--side);transform:rotate(45deg);box-shadow:-1px 1px 0 rgba(0,0,0,.06)}
  .pop.left::before{left:-6px}
  .pop.right::before{right:-6px;box-shadow:1px -1px 0 rgba(0,0,0,.06)}
  .pop:focus{outline:none}
  form{display:grid;gap:0.625rem;position:relative}
  .ttl{font-size:1.0625rem;font-weight:700;border:0;border-left:3px solid var(--accent);border-radius:2px;padding:0.25rem 0.625rem;background:transparent}
  .card{background:var(--bg);border:1px solid var(--line);border-radius:10px;font-size:0.8125rem}
  .line{display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;min-height:2.375rem;padding:0.25rem 0.625rem;width:100%;text-align:left}
  .line+.line{border-top:1px solid var(--line)}
  .grow{flex:1;min-width:0}
  .chip{background:var(--fill);border:0;border-radius:7px;padding:0.1875rem 0.25rem;width:auto;min-width:0;font-size:0.75rem}
  .card{min-width:0}
  .times{margin-left:auto;display:flex;gap:0.25rem}
  select{border:0;background:transparent;max-width:11rem}
  .txt{flex:1;border:0;background:transparent;padding:0.25rem 0}
  .addp{color:var(--accent);font-weight:600}
  .dot{width:0.625rem;height:0.625rem;border-radius:50%;flex:none}
  .hint{font-size:0.75rem;color:var(--muted)}
  .acts{display:flex;justify-content:flex-end;gap:0.5rem;margin-top:0.25rem}
</style>
