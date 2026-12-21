<script lang="ts">
  import { onMount } from "svelte";
  import { addDays, firstDay, localMs, occurrences, wallIn, weekStart } from "../../lib/calendar";
  import { fmtDayLong, fmtMonth, locale } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { CAL_MODES, store, type CalMode } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import CalAgenda from "./CalAgenda.svelte";
  import CalMonth from "./CalMonth.svelte";
  import CalTimeGrid from "./CalTimeGrid.svelte";
  import CalYear from "./CalYear.svelte";
  import EventQuick from "./EventQuick.svelte";
  import { hasFiles, icsFile } from "./dnd";

  onMount(() => { void store.openCalendar(); });
  const v = $derived(store.view.kind === "calendar" ? store.view : { kind: "calendar" as const, mode: "week" as CalMode, date: store.today });
  const first = $derived(firstDay(locale()));
  /** The days on screen and the range whose occurrences are expanded. */
  const range = $derived.by(() => {
    const d = v.date;
    if (v.mode === "day") return { days: [d], from: d, to: addDays(d, 1) };
    if (v.mode === "week") { const a = weekStart(d, first); return { days: Array.from({ length: 7 }, (_, i) => addDays(a, i)), from: a, to: addDays(a, 7) }; }
    if (v.mode === "month") {
      const m1 = d.slice(0, 8) + "01", a = weekStart(m1, first), next = addDays(m1, 32).slice(0, 8) + "01";
      const n = Math.ceil((Math.round((localMs(next) - localMs(a)) / 86400000)) / 7) * 7;
      return { days: Array.from({ length: n }, (_, i) => addDays(a, i)), from: a, to: addDays(a, n) };
    }
    if (v.mode === "year") return { days: [], from: `${d.slice(0, 4)}-01-01`, to: `${+d.slice(0, 4) + 1}-01-01` };
    return { days: [], from: d, to: addDays(d, 60) };
  });
  const occ = $derived(store.calReady ? occurrences(store.recs.event, store.calMap, localMs(range.from), localMs(range.to), undefined, store.invited) : []);
  const tasks = $derived(v.mode === "year" ? [] : store.taskLayer(range.from, range.to));

  // a .ics file dropped anywhere on the calendar opens the import preview (D-093, D-103)
  let dropping = $state(false);
  const target = $derived(store.calendars.find((c) => !c.hidden && c.kind === "local" && (c.role === "owner" || c.role === "write")) ?? null);
  async function dropIcs(e: DragEvent) {
    dropping = false;
    const f = icsFile(e);
    if (!f) return;
    e.preventDefault();
    if (target) store.calImport = { name: f.name, ics: await f.text(), calendarId: target.id };
  }

  /** "**Prosinec** 2026", "**Středa 23.** prosince": the part that tells the views apart is strong, the rest is grey. */
  const title = $derived.by((): [string, string] => {
    if (v.mode === "year") return [v.date.slice(0, 4), ""];
    if (v.mode === "day") { const s = fmtDayLong(v.date), i = s.lastIndexOf(" "); return [s.slice(0, i), s.slice(i + 1)]; }
    const d = v.mode === "week" ? addDays(weekStart(v.date, first), 3) : v.date;
    return [fmtMonth(d), d.slice(0, 4)];
  });

  // motion (D-102): a click on the switcher fades, the arrows slide in from the side they came from, keys jump
  let anim = $state<"none" | "fade" | "next" | "prev">("none");
  let gen = $state(0);
  function go(mode: CalMode, date: string, how: typeof anim) {
    anim = how; gen++;
    store.go({ kind: "calendar", mode, date });
  }
  function step(dir: 1 | -1, how: typeof anim) {
    const d = v.date;
    const next = v.mode === "day" ? addDays(d, dir) : v.mode === "week" ? addDays(d, 7 * dir) : v.mode === "agenda" ? addDays(d, 30 * dir)
      : v.mode === "month" ? addDays(d.slice(0, 8) + "01", dir > 0 ? 32 : -1).slice(0, 8) + "01" : `${+d.slice(0, 4) + dir}${d.slice(4)}`;
    go(v.mode, next, how);
  }
  /** "New event": an hour from the next full hour today, or 9:00 on another day. */
  function newEvent() {
    const cal = store.defaultCalendar;
    if (!cal) return;
    const day = v.mode === "day" ? v.date : store.today;
    const h = day === store.today ? Math.min(23, new Date().getHours() + 1) : 9;
    const s = localMs(`${day}T${String(h).padStart(2, "0")}:00`);
    store.calSel = null;
    store.calDraft = { start: wallIn(s, null), end: wallIn(s + 3600000, null), allDay: false, calendarId: cal.id, title: "" };
  }
  const KEYS: Record<string, CalMode> = { d: "day", w: "week", m: "month", y: "year", a: "agenda" };
  function keys(e: KeyboardEvent) {
    const el = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? "") || el?.isContentEditable || store.globalSearch || store.calAsk || store.calImport || store.calAdd || store.calShareId) return;
    const k = e.key.toLowerCase();
    if (KEYS[k]) { e.preventDefault(); go(KEYS[k]!, v.date, "none"); }
    else if (k === "t") { e.preventDefault(); go(v.mode, store.today, "none"); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { if (el?.closest(".ke,.kme,.row")) return; e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1, "none"); }
    else if (k === "n") { e.preventDefault(); newEvent(); }
    else if (k === "e" && store.calSel) { e.preventDefault(); store.calEditing = true; }
    else if (e.key === "Escape") { store.calDraft = null; store.calSel = null; }
  }
  const LABEL: Record<CalMode, Parameters<typeof t>[0]> = { day: "calDay", week: "calWeek", month: "calMonth", year: "calYear", agenda: "calAgenda" };
</script>

<svelte:window onkeydown={keys} />

<main class="main kmain" class:dropping aria-label={t("modCalendar")}
  ondragover={(e) => { if (hasFiles(e) && target) { e.preventDefault(); dropping = true; } }}
  ondragleave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) dropping = false; }}
  ondrop={(e) => void dropIcs(e)}>
  <div class="ktb">
    <h1><b>{title[0]}</b> {title[1]}</h1>
    <div class="kseg" role="radiogroup" aria-label={t("calViews")}>
      {#each CAL_MODES as m (m)}
        <button role="radio" aria-checked={v.mode === m} class:on={v.mode === m} title={m.charAt(0).toUpperCase()} onclick={() => { if (v.mode !== m) go(m, v.date, "fade"); }}>{t(LABEL[m])}</button>
      {/each}
    </div>
    <div class="knav">
      <button aria-label={t("calPrev")} title={t("calPrev")} onclick={() => step(-1, "prev")}><Icon name="chevleft" size={16} /></button>
      <button class="td" title="T" onclick={() => go(v.mode, store.today, "fade")}>{t("today")}</button>
      <button aria-label={t("calNext")} title={t("calNext")} onclick={() => step(1, "next")}><Icon name="chev" size={16} /></button>
    </div>
    <button class="round new" aria-label={t("calNewEvent")} title={`${t("calNewEvent")} (N)`} disabled={!store.defaultCalendar} onclick={newEvent}><Icon name="plus" size={18} /></button>
    {#if v.mode !== "year"}<button class="round pr" aria-label={t("calPrint")} title={t("calPrint")} onclick={() => window.print()}><Icon name="printer" size={16} /></button>{/if}
    <button class="find" aria-label={t("globalSearch")} title="⌘K" onclick={() => (store.globalSearch = true)}><Icon name="search" size={15} /><span>{t("calSearchEvents")}</span></button>
  </div>
  {#if dropping}<div class="drophint" aria-live="polite">{t("calDropIcs", target?.name ?? "")}</div>{/if}
  {#if store.calError}
    <p class="err">{t("calLoadErr")} <button class="btn" onclick={() => void store.openCalendar()}>{t("retry")}</button></p>
  {:else if !store.calReady}
    <div class="loading" aria-busy="true"></div>
  {:else}
    {#key `${gen}`}
      <div class="kbody {anim}">
        {#if v.mode === "day" || v.mode === "week"}<CalTimeGrid days={range.days} {occ} {tasks} />
        {:else if v.mode === "month"}<CalMonth days={range.days} month={v.date} {occ} {tasks} />
        {:else if v.mode === "year"}<CalYear year={v.date.slice(0, 4)} {occ} />
        {:else}<CalAgenda from={v.date} {occ} {tasks} />{/if}
      </div>
    {/key}
  {/if}
</main>

{#if store.calDraft}<EventQuick />{/if}

<style>
  .kmain{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;padding:0.875rem 1.25rem 0;overflow:hidden;container-type:inline-size}
  .ktb{display:flex;align-items:center;gap:0.625rem;padding-bottom:0.75rem;flex-wrap:wrap}
  h1{font-size:1.25rem;font-weight:400;letter-spacing:-.02em;color:var(--muted);white-space:nowrap;margin-right:auto}
  h1 b{font-weight:700;color:var(--ink)}
  .kseg{display:flex;padding:2px;border-radius:99px;background:var(--fill);font-size:0.8125rem;font-weight:500}
  .kseg button{padding:0.25rem 0.75rem;border-radius:99px;transition:background-color 140ms ease}
  .kseg button.on{background:var(--bg);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.14)}
  .knav,.round,.find{border:1px solid var(--line);border-radius:99px;background:var(--bg);font-size:0.8125rem;height:2rem}
  .knav{display:flex;align-items:center;padding:0 0.125rem}
  .knav button{display:grid;place-items:center;height:1.625rem;min-width:1.75rem;border-radius:99px}
  .knav .td{padding:0 0.625rem}
  .round{width:2rem;display:grid;place-items:center;flex:none}
  .round:disabled{opacity:.4;cursor:default}
  .find{display:flex;align-items:center;gap:0.375rem;padding:0 0.75rem;width:12rem;background:var(--fill);border-color:transparent;color:var(--muted);text-align:left;white-space:nowrap;overflow:hidden}
  .knav button:active,.round:active:not(:disabled){transform:scale(.94)}
  @media (hover:hover) and (pointer:fine){.knav button:hover,.round:hover:not(:disabled){background:var(--fill)}}
  /* a narrow pane: the search shrinks to its icon, the label stays for screen readers (D-103) */
  @container (max-width:60rem){
    .find{width:2rem;padding:0;justify-content:center}
    .find span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  }
  @media (pointer:coarse){.knav,.round,.find{height:2.75rem}.knav button{height:2.5rem;min-width:2.75rem}.round,.find{min-width:2.75rem}.kseg button{min-height:2.5rem}}
  .kbody{display:flex;flex-direction:column;flex:1;min-height:0}
  .kbody.fade{transition:opacity 160ms var(--ease-out)}
  .kbody.next,.kbody.prev{transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out)}
  @starting-style{
    .kbody.fade{opacity:0}
    .kbody.next{opacity:0;transform:translateX(16px)}
    .kbody.prev{opacity:0;transform:translateX(-16px)}
  }
  @media (prefers-reduced-motion:reduce){@starting-style{.kbody.next,.kbody.prev{transform:none}}}
  .err{color:var(--muted);display:flex;gap:0.75rem;align-items:center;padding:2rem 0}
  .loading{flex:1}
  @media (max-width:760px){.kmain{padding:0.75rem 0.75rem 0}.kseg button{padding:0.25rem 0.5rem}h1{font-size:1.125rem;width:100%}}
  .kmain.dropping{box-shadow:inset 0 0 0 2px var(--accent);border-radius:12px}
  .drophint{position:absolute;inset:auto 0 1.5rem;margin:auto;width:fit-content;background:var(--accent);color:#fff;font-weight:600;font-size:0.875rem;padding:0.5rem 1rem;border-radius:99px;pointer-events:none;z-index:6}
  /* print (D-099): the week, month and agenda on paper, without the controls */
  @media print{
    .ktb .knav,.ktb .kseg,.ktb button{display:none}
    .kmain{overflow:visible;padding:0;display:block}
    .kbody{display:block}
  }
</style>
