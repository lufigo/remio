<script lang="ts">
  import { onMount } from "svelte";
  import { addDays, firstDay, isoWeek, localMs, occurrences, wallIn, weekStart } from "../../lib/calendar";
  import { fmtDayLong, fmtMonthYear, locale } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { CAL_MODES, store, type CalMode } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import CalAgenda from "./CalAgenda.svelte";
  import CalMonth from "./CalMonth.svelte";
  import CalTimeGrid from "./CalTimeGrid.svelte";
  import CalYear from "./CalYear.svelte";
  import EventQuick from "./EventQuick.svelte";
  import ImportIcs from "./ImportIcs.svelte";
  import CalAdd from "./CalAdd.svelte";
  import { hasFiles, icsFile } from "./dnd";
  import SeriesAsk from "./SeriesAsk.svelte";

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

  const title = $derived(v.mode === "year" ? v.date.slice(0, 4) : v.mode === "day" ? fmtDayLong(v.date) : fmtMonthYear(v.mode === "week" ? addDays(weekStart(v.date, first), 3) : v.date));
  const sub = $derived(v.mode === "week" ? t("calWeekN", String(isoWeek(v.date))) : v.mode === "day" ? fmtMonthYear(v.date) : v.mode === "month" ? t("calWeeksN", String(isoWeek(range.from)), String(isoWeek(addDays(range.to, -1)))) : "");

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
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? "") || el?.isContentEditable || store.globalSearch || store.calAsk || store.calImport || store.calAdd) return;
    const k = e.key.toLowerCase();
    if (KEYS[k]) { e.preventDefault(); go(KEYS[k]!, v.date, "none"); }
    else if (k === "t") { e.preventDefault(); go(v.mode, store.today, "none"); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { if (el?.closest(".ke,.kme,.row")) return; e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1, "none"); }
    else if (k === "n") { e.preventDefault(); newEvent(); }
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
    <div class="ktt"><h1>{title}</h1>{#if sub}<span>{sub}</span>{/if}</div>
    <div class="knav">
      <button class="kbtn" aria-label={t("calPrev")} title={t("calPrev")} onclick={() => step(-1, "prev")}><Icon name="chevleft" size={18} /></button>
      <button class="kbtn" title="T" onclick={() => go(v.mode, store.today, "fade")}>{t("today")}</button>
      <button class="kbtn" aria-label={t("calNext")} title={t("calNext")} onclick={() => step(1, "next")}><Icon name="chev" size={18} /></button>
    </div>
    <div class="kseg" role="radiogroup" aria-label={t("calViews")}>
      {#each CAL_MODES as m (m)}
        <button role="radio" aria-checked={v.mode === m} class:on={v.mode === m} title={m.charAt(0).toUpperCase()} onclick={() => { if (v.mode !== m) go(m, v.date, "fade"); }}>{t(LABEL[m])}</button>
      {/each}
    </div>
    <button class="kbtn icon" class:narrow={!!(store.calSel || store.calShareId || store.selected)} aria-label={t("globalSearch")} title="⌘K" onclick={() => (store.globalSearch = true)}><Icon name="search" size={18} /><span>{t("search")}</span></button>
    {#if v.mode !== "year"}<button class="kbtn icon pr" aria-label={t("calPrint")} title={t("calPrint")} onclick={() => window.print()}><Icon name="printer" size={18} /></button>{/if}
    <button class="btn primary new" class:narrow={!!(store.calSel || store.calShareId || store.selected)} title="N" disabled={!store.defaultCalendar} onclick={newEvent}><Icon name="plus" size={18} /><span>{t("calNewEvent")}</span></button>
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
{#if store.calAsk}<SeriesAsk />{/if}
{#if store.calImport}<ImportIcs />{/if}
{#if store.calAdd}<CalAdd />{/if}

<style>
  .kmain{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;padding:1.125rem 1.5rem 0;overflow:hidden}
  .ktb{display:flex;align-items:center;gap:0.75rem;padding-bottom:0.875rem;flex-wrap:wrap}
  .ktt{display:flex;flex-direction:column;margin-right:auto;line-height:1.15;min-width:0}
  h1{font-size:1.75rem;font-weight:800;letter-spacing:-.03em;white-space:nowrap}
  .ktt span{font-size:0.8125rem;color:var(--muted)}
  .knav{display:flex;gap:0.25rem}
  .kbtn{display:inline-flex;align-items:center;gap:0.375rem;height:2rem;padding:0 0.75rem;border-radius:9px;background:var(--fill);font-weight:600;font-size:0.8125rem;transition:background-color 140ms ease,transform 120ms var(--ease-out)}
  .kbtn:active{transform:scale(.96)}
  .knav .kbtn:not(:nth-child(2)){padding:0;width:2rem;justify-content:center}
  .kseg{display:flex;padding:2px;border-radius:10px;background:var(--fill);font-size:0.8125rem;font-weight:600}
  .kseg button{padding:0.375rem 0.75rem;border-radius:8px;color:var(--muted);transition:background-color 140ms ease,color 140ms ease}
  .kseg button.on{background:var(--bg);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
  .new{display:inline-flex;align-items:center;gap:0.375rem}
  /* with the detail open the search and the new button shrink to icons, the label stays for screen readers and the tooltip (D-103) */
  .narrow span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .narrow{padding:0 0.5rem}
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
  @media (max-width:760px){.kmain{padding:0.75rem 0.75rem 0}.kseg button{padding:0.375rem 0.5rem}h1{font-size:1.375rem}}
  .pr{padding:0;width:2rem;justify-content:center}
  .kmain.dropping{box-shadow:inset 0 0 0 2px var(--accent);border-radius:12px}
  .drophint{position:absolute;inset:auto 0 1.5rem;margin:auto;width:fit-content;background:var(--accent);color:#fff;font-weight:600;font-size:0.875rem;padding:0.5rem 1rem;border-radius:99px;pointer-events:none;z-index:6}
  /* print (D-099): the week, month and agenda on paper, without the controls */
  @media print{
    .ktb .knav,.ktb .kseg,.ktb .kbtn,.ktb .new{display:none}
    .kmain{overflow:visible;padding:0;display:block}
    .kbody{display:block}
  }
</style>
