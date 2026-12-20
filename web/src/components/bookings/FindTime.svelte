<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../lib/api";
  import { bk, durationText, type Availability, type FreeBusy } from "../../lib/bookings.svelte";
  import { addDays, localDate, localMs, wallIn, weekday, type Occ } from "../../lib/calendar";
  import { fmtDayLong, fmtDayMonth, fmtHour, fmtRange, fmtWeekdayShort } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { exit } from "../../lib/motion";
  import { store, type Attendees } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  /**
   * Najít čas (WebRezNajit, D-108): busy blocks of the people at an event, only of those who share them; the others
   * are "unknown". Picking a time moves the event, a series asks for the scope as any other change.
   */
  let { o, att, onclose }: { o: Occ; att: Attendees; onclose: () => void } = $props();

  type Person = { id: string; name: string; me: boolean };
  const people = $derived.by(() => {
    const out: Person[] = [];
    const add = (id: string, name: string) => { if (!out.some((p) => p.id === id)) out.push({ id, name, me: id === store.me?.id }); };
    if (store.me) add(store.me.id, store.me.display_name);
    if (att.organizer) add(att.organizer.user_id, att.organizer.display_name);
    for (const a of att.attendees) if (a.response !== "declined") add(a.user_id, a.display_name);
    return out.slice(0, 20);
  });

  // svelte-ignore state_referenced_locally
  let day = $state(o.startMs > Date.now() ? localDate(o.startMs) : store.today);
  // svelte-ignore state_referenced_locally
  let dur = $state(Math.max(15, Math.round((o.endMs - o.startMs) / 60000)));
  let workOnly = $state(true);
  // svelte-ignore state_referenced_locally
  let sel = $state<number | null>(o.startMs);
  let mine = $state<Availability | null>(null);
  let data = $state<{ from: number; users: FreeBusy[] } | null>(null);
  let failed = $state(false);

  onMount(() => { void api<Availability>("/calendar/availability").then((a) => (mine = a), () => (mine = null)); });

  /** Working hours of a day as [from, to] in hours, from my free-time settings. */
  function hoursOf(d: string): [number, number] | null {
    const rs = mine?.hours[String(weekday(d)) as "1"];
    if (!rs?.length) return null;
    const h = (s: string) => +s.slice(0, 2) + +s.slice(3, 5) / 60;
    return [Math.min(...rs.map((r) => h(r[0]))), Math.max(...rs.map((r) => h(r[1])))];
  }
  const span = $derived.by((): [number, number] => {
    if (!workOnly) return [6, 22];
    const w = hoursOf(day) ?? [8, 18];
    return [Math.floor(w[0]), Math.ceil(w[1])];
  });

  // one request covers the day and the week after it, for the suggestions
  $effect(() => {
    const from = localMs(day), to = localMs(addDays(day, 8)), ids = people.map((p) => p.id);
    failed = false;
    let live = true;
    bk.freeBusy(ids, from, to, o.master.id).then((r) => { if (live) data = { from, users: r.users }; }, () => { if (live) failed = true; });
    return () => { live = false; };
  });
  const byId = $derived(new Map((data?.users ?? []).map((u) => [u.user_id, { known: u.known, busy: u.busy.map((b) => [Date.parse(b.start), Date.parse(b.end)] as [number, number]) }])));
  const free = (a: number, b: number) => people.every((p) => { const u = byId.get(p.id); return !u?.known || !u.busy.some(([s, e]) => s < b && e > a); });
  const unknown = $derived(people.filter((p) => byId.get(p.id) && !byId.get(p.id)!.known));

  /** The first three times in the week ahead when everyone known is free, inside working hours when that is on. */
  const suggestions = $derived.by(() => {
    if (!data) return [];
    const out: number[] = [];
    const now = Date.now(), len = dur * 60000;
    for (let i = 0; i < 8 && out.length < 3; i++) {
      const d = addDays(day, i);
      const [a, b] = workOnly ? (hoursOf(d) ?? (mine ? null : [8, 18])) ?? [0, 0] : [8, 20];
      for (let m = localMs(d) + a * 3600000; m + len <= localMs(d) + b * 3600000 && out.length < 3; m += 30 * 60000) {
        if (m > now && free(m, m + len)) out.push(m);
      }
    }
    return out;
  });

  const dayStart = $derived(localMs(day));
  const pct = (ms: number) => ((ms - dayStart) / 3600000 - span[0]) / (span[1] - span[0]) * 100;
  const clip = (x: number) => Math.max(0, Math.min(100, x));
  const hours = $derived(Array.from({ length: span[1] - span[0] + 1 }, (_, i) => span[0] + i).filter((h, i, a) => a.length <= 12 || i % 2 === 0));
  const selOnDay = $derived(sel !== null && localDate(sel) === day);

  function pick(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const m = Math.round(((span[0] + x * (span[1] - span[0])) * 60) / 15) * 15;
    sel = dayStart + m * 60000;
  }
  function setStartTime(v: string) { if (/^\d{2}:\d{2}$/.test(v)) sel = localMs(`${day}T${v}`); }
  function use() {
    if (sel === null) return;
    store.editOcc(o, { start: wallIn(sel, o.startTz), end: wallIn(sel + dur * 60000, o.endTz) });
    onclose();
  }
  const busyLabel = (p: Person) => {
    const u = byId.get(p.id);
    if (!u) return p.name;
    if (!u.known) return `${p.name}: ${t("bk_unknown")}`;
    const bs = u.busy.filter(([s, e]) => e > dayStart && s < dayStart + 86400000);
    return `${p.name}: ${bs.length ? bs.map(([s, e]) => fmtRange(s, e)).join(", ") : t("calFree")}`;
  };
  const DURS = [15, 30, 45, 60, 90, 120];
  const COLORS = ["#0071e3", "#0e7c86", "#8e3fc8", "#c46f00", "#c0204a", "#1b8a3d"];
  const colorOf = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]!;
  const hm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
</script>

<!-- capture, so Escape closes only this dialog and not the event detail under it -->
<svelte:window onkeydowncapture={(e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); onclose(); } }} />
<div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) onclose(); }}>
  <div class="dlg" out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-labelledby="ft-title">
    <div class="hd">
      <div class="tt"><h2 id="ft-title">{t("bk_findTime")}</h2><span>{o.ev.title || t("untitled")} · {durationText(dur)} · {t("bk_peopleN", String(people.length))}</span></div>
      <button class="btn" onclick={onclose}>{t("cancel")}</button>
      <button class="btn primary" disabled={sel === null} onclick={use}>{sel === null ? t("bk_use") : t("bk_useAt", `${fmtWeekdayShort(localDate(sel))} ${fmtRange(sel, sel + dur * 60000)}`)}</button>
    </div>

    <div class="bar">
      <div class="dnav">
        <button aria-label={t("bk_prevDay")} onclick={() => (day = addDays(day, -1))} disabled={day <= store.today}><Icon name="chevleft" size={18} /></button>
        <b>{fmtDayLong(day)}</b>
        <button aria-label={t("bk_nextDay")} onclick={() => (day = addDays(day, 1))}><Icon name="chev" size={18} /></button>
      </div>
      <label>{t("bk_duration")} <select bind:value={dur}>{#each DURS.includes(dur) ? DURS : [...DURS, dur].sort((a, b) => a - b) as m (m)}<option value={m}>{durationText(m)}</option>{/each}</select></label>
      <label>{t("bk_start")} <input type="time" step="900" value={selOnDay ? hm(sel!) : ""} onchange={(e) => setStartTime(e.currentTarget.value)} /></label>
      <label class="wo">{t("bk_workOnly")} <input class="sw" type="checkbox" role="switch" bind:checked={workOnly} /></label>
    </div>

    {#if failed}<p class="note">{t("bk_findErr")}</p>{/if}
    <div class="find" style:--rn="11rem">
      <div class="rh">{#each hours as h (h)}<span style:left={`calc(var(--rn) + (100% - var(--rn)) * ${(h - span[0]) / (span[1] - span[0])})`}>{fmtHour(h)}</span>{/each}</div>
      {#each people as p (p.id)}
        {@const u = byId.get(p.id)}
        <div class="rn"><span class="av sm" style:--c={colorOf(p.id)} aria-hidden="true">{p.name.trim().charAt(0).toUpperCase()}</span><span class="nm">{p.name}{#if p.me}<small>{t("you")}</small>{:else if u && !u.known}<small>{t("bk_notShared")}</small>{/if}</span></div>
        <div class="tl" role="img" aria-label={busyLabel(p)}>
          {#if u && !u.known}<span class="bz unk">{t("bk_unknown")}</span>
          {:else if u}
            {#each u.busy.filter(([s, e]) => clip(pct(e)) > clip(pct(s))) as [s, e] (s)}
              <span class="bz" style:left={`${clip(pct(s))}%`} style:width={`${clip(pct(e)) - clip(pct(s))}%`}>{e - s >= 3600000 ? t("bk_busyWord") : ""}</span>
            {/each}
          {/if}
        </div>
      {/each}
      <!-- the whole area picks a start time with the mouse; the time field and the suggestions do it from the keyboard -->
      <div class="hit" role="presentation" onclick={pick}></div>
      {#if selOnDay}
        <div class="sel" style:left={`calc(var(--rn) + (100% - var(--rn)) * ${clip(pct(sel!)) / 100})`} style:width={`calc((100% - var(--rn)) * ${(clip(pct(sel! + dur * 60000)) - clip(pct(sel!))) / 100})`}>
          <b>{fmtRange(sel!, sel! + dur * 60000)}</b>
        </div>
      {/if}
    </div>
    <div class="leg"><span><i></i>{t("bk_busyWord")}</span><span><i class="unk"></i>{t("bk_unknown")}</span><span><i class="s"></i>{t("bk_selected")}</span></div>

    <h3>{t("bk_suggestions")}</h3>
    <div class="sugs">
      {#each suggestions as m (m)}
        <button class="sug" class:on={sel === m} aria-pressed={sel === m} onclick={() => { sel = m; day = localDate(m); }}>
          {#if sel === m}<Icon name="check" size={14} />{/if}{fmtWeekdayShort(localDate(m))} {fmtDayMonth(localDate(m))} {fmtRange(m, m + dur * 60000)}</button>
      {:else}<p class="note">{data ? t("bk_noSuggestions") : t("calSubLoading")}</p>{/each}
    </div>
    {#if unknown.length}<p class="note">{t("bk_unknownHint", unknown.map((p) => p.name).join(", "))}</p>{/if}
  </div>
</div>

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:20}
  .dlg{background:var(--bg);border-radius:16px;width:min(64rem,96vw);max-height:92vh;overflow:auto;padding:1.25rem 1.5rem 1.5rem;display:flex;flex-direction:column;gap:0.875rem}
  .hd{display:flex;align-items:center;gap:0.625rem;flex-wrap:wrap}
  .tt{display:flex;flex-direction:column;margin-right:auto;min-width:0}
  h2{font-size:1.375rem;font-weight:800;letter-spacing:-.02em;margin:0}
  .tt span{font-size:0.8125rem;color:var(--muted)}
  .bar{display:flex;align-items:center;gap:1.25rem;flex-wrap:wrap;font-size:0.875rem}
  .bar label{display:flex;align-items:center;gap:0.5rem;color:var(--muted)}
  .bar input[type=time]{width:6.5rem}
  .wo{margin-left:auto}
  .dnav{display:flex;align-items:center;gap:0.375rem}
  .dnav b{min-width:12rem;text-align:center}
  .dnav button{width:2rem;height:2rem;display:grid;place-items:center;border-radius:9px;background:var(--fill)}
  .dnav button:disabled{opacity:.4}
  .find{position:relative;display:grid;grid-template-columns:var(--rn) 1fr;row-gap:0.5rem;padding-top:1.5rem}
  .rh{position:absolute;left:0;right:0;top:0;height:1.25rem;font-size:0.6875rem;color:var(--muted)}
  .rh span{position:absolute;transform:translateX(-50%)}
  .rh span:first-child{transform:none}
  .rn{display:flex;align-items:center;gap:0.5rem;font-size:0.875rem;font-weight:600;min-width:0}
  .nm{display:grid;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .nm small{color:var(--muted);font-weight:400;font-size:0.75rem}
  .tl{position:relative;height:2.25rem;background:var(--fill);border-radius:8px;overflow:hidden}
  .bz{position:absolute;top:0;bottom:0;background:color-mix(in srgb,var(--ink) 55%,var(--bg));color:var(--bg);font-size:0.6875rem;font-weight:600;display:flex;align-items:center;justify-content:center;overflow:hidden;white-space:nowrap}
  .bz.unk{left:0;right:0;background:repeating-linear-gradient(135deg,var(--fill) 0 6px,color-mix(in srgb,var(--ink) 10%,var(--fill)) 6px 12px);color:var(--muted)}
  .hit{position:absolute;left:var(--rn);right:0;top:1.5rem;bottom:0;cursor:crosshair}
  .sel{position:absolute;top:1.25rem;bottom:-0.25rem;border:2px solid var(--accent);border-radius:9px;background:color-mix(in srgb,var(--accent) 14%,transparent);pointer-events:none;min-width:2px}
  .sel b{position:absolute;bottom:100%;left:0;font-size:0.6875rem;color:var(--accent);white-space:nowrap;background:var(--bg);padding:0 0.25rem}
  .leg{display:flex;gap:1.25rem;font-size:0.75rem;color:var(--muted)}
  .leg span{display:flex;align-items:center;gap:0.375rem}
  .leg i{width:14px;height:10px;border-radius:3px;background:color-mix(in srgb,var(--ink) 55%,var(--bg))}
  .leg i.unk{background:repeating-linear-gradient(135deg,var(--fill) 0 3px,color-mix(in srgb,var(--ink) 18%,var(--fill)) 3px 6px)}
  .leg i.s{background:transparent;border:2px solid var(--accent)}
  h3{font-size:0.875rem;margin:0.25rem 0 0;color:var(--muted)}
  .sugs{display:flex;gap:0.5rem;flex-wrap:wrap}
  .sug{display:inline-flex;align-items:center;gap:0.375rem;padding:0.5rem 0.875rem;border-radius:10px;border:1.5px solid var(--line);font-weight:600;font-size:0.875rem;transition:transform 120ms var(--ease-out)}
  .sug:active{transform:scale(.97)}
  .sug.on{border-color:var(--accent);color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,var(--bg))}
  .note{color:var(--muted);font-size:0.8125rem;margin:0}
  .sw{appearance:none;-webkit-appearance:none;width:46px;height:28px;border-radius:99px;background:var(--fill);position:relative;flex:none;padding:0;border:0;cursor:pointer;transition:background-color 180ms var(--ease-out)}
  .sw::after{content:"";position:absolute;left:2px;top:2px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform 180ms var(--ease-out)}
  .sw:checked{background:var(--accent)}
  .sw:checked::after{transform:translateX(18px)}
  @media (max-width:640px){.find{--rn:6rem !important}.wo{margin-left:0}}
</style>
