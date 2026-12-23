<script lang="ts">
  import { addDays, daysOf, isoWeek, localMs, type Occ, type TaskOcc } from "../../lib/calendar";
  import { fmtTime, fmtWeekdayShort } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import { evLabel } from "./label";
  import { dragEvent, dragged, droppedOn, hasEvent, hasTask, TASK_MIME } from "./dnd";
  import TaskChip from "./TaskChip.svelte";

  let { days, month, occ, tasks = [] }: { days: string[]; month: string; occ: Occ[]; tasks?: TaskOcc[] } = $props();
  const tasksOn = $derived.by(() => {
    const m = new Map<string, TaskOcc[]>();
    for (const tk of tasks) m.set(tk.date, [...(m.get(tk.date) ?? []), tk]);
    return m;
  });
  /** A task or an event dropped on another day keeps its time (D-094). */
  function drop(e: DragEvent, d: string) {
    if (hasEvent(e) && dragged.o) {
      e.preventDefault();
      const to = droppedOn(dragged.o, dragged.day, d);
      if (to) store.editOcc(dragged.o, to);
      return;
    }
    const id = e.dataTransfer?.getData(TASK_MIME);
    const x = id ? store.tasks.find((q) => q.id === id) : null;
    if (!x) return;
    e.preventDefault();
    store.moveTask(x, d, x.remindTime?.slice(0, 5) ?? null);
  }

  const weeks = $derived(Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7)));
  const byDay = $derived.by(() => {
    const m = new Map<string, Occ[]>();
    for (const o of occ) {
      const [a, b] = daysOf(o);
      for (let d = a; d <= b; d = addDays(d, 1)) m.set(d, [...(m.get(d) ?? []), o]);
    }
    // all-day first, then by time
    for (const list of m.values()) list.sort((x, y) => Number(y.allDay) - Number(x.allDay) || x.startMs - y.startMs);
    return m;
  });
  const MAX = 3;
  const isWeekend = (d: string) => { const w = new Date(localMs(d)).getDay(); return w === 0 || w === 6; };
  const open = (o: Occ) => { store.calDraft = null; store.calSel = { id: o.master.id, rid: o.recurrenceId }; };
  function newOn(a: string, b = a, el?: HTMLElement) {
    if (!store.defaultCalendar) return;
    store.calSel = null;
    const r = el?.getBoundingClientRect();
    store.calDraft = { start: a, end: addDays(b, 1), allDay: true, calendarId: store.defaultCalendar.id, title: "", ...(r ? { x: r.right, xl: r.left, y: r.top + 40 } : {}) };
  }
  // press on a day and drag over others: an all-day event across them (mouse and pen, a finger scrolls)
  let sweep = $state<{ a: string; b: string; moved: boolean; el: HTMLElement } | null>(null);
  function down(e: PointerEvent, d: string) {
    if (e.button !== 0 || e.pointerType === "touch" || (e.target as HTMLElement).closest("button,.kmt")) return;
    sweep = { a: d, b: d, moved: false, el: e.currentTarget as HTMLElement };
  }
  function enter(e: PointerEvent, d: string) {
    if (sweep) sweep = { ...sweep, b: d, moved: true, el: e.currentTarget as HTMLElement };
  }
  function up() {
    const s = sweep;
    sweep = null;
    if (s?.moved) newOn(s.a < s.b ? s.a : s.b, s.a < s.b ? s.b : s.a, s.el);
  }
  /** Days under the drag, or under the drawn all-day draft. */
  const picked = $derived.by((): [string, string] | null => {
    if (sweep?.moved) return sweep.a < sweep.b ? [sweep.a, sweep.b] : [sweep.b, sweep.a];
    const d = store.calDraft;
    return d?.allDay ? [d.start, addDays(d.end, -1)] : null;
  });
</script>

<svelte:window onpointerup={up} onpointercancel={() => (sweep = null)} />

<div class="kmg" style:--rows={weeks.length} role="grid" aria-label={t("calGrid")}>
  {#each weeks[0]! as d (d)}<div class="kmh" role="columnheader">{fmtWeekdayShort(d)}</div>{/each}
  {#each weeks as w (w[0])}
    {#each w as d, i (d)}
      {@const list = byDay.get(d) ?? []}
      {@const tl = tasksOn.get(d) ?? []}
      {@const room = Math.max(0, MAX - list.length)}
      {@const hidden = list.length > MAX ? list.length - MAX + 1 + tl.length : tl.length > room ? tl.length - Math.max(0, room - 1) : 0}
      <div class="kmc" class:out={d.slice(0, 7) !== month.slice(0, 7)} class:weekend={isWeekend(d)} class:today={d === store.today} class:picked={!!picked && d >= picked[0] && d <= picked[1]} role="gridcell" tabindex="-1" ondblclick={() => newOn(d)}
        onpointerdown={(e) => down(e, d)} onpointerenter={(e) => enter(e, d)}
        ondragover={(e) => { if (hasTask(e) || hasEvent(e)) e.preventDefault(); }} ondrop={(e) => drop(e, d)}>
        <div class="kmn">
          <button class="dn" aria-label={d} aria-current={d === store.today ? "date" : undefined} onclick={() => store.go({ kind: "calendar", mode: "day", date: d })}>{+d.slice(8)}</button>
          {#if i === 0}<span class="wk">{isoWeek(d)}</span>{/if}
        </div>
        {#each list.slice(0, list.length > MAX ? MAX - 1 : MAX) as o (o.key)}
          <button class="kme" class:ad={o.allDay} class:sel={store.calSel?.id === o.master.id && store.calSel.rid === o.recurrenceId} style:--ec={o.ev.color ?? o.cal.color}
            data-ev={`${o.master.id}|${o.recurrenceId ?? ""}`} aria-label={evLabel(o)} onclick={() => open(o)} draggable={store.canEditOcc(o)} ondragstart={(e) => dragEvent(e, o, d)}>
            {#if !o.allDay}<i></i>{/if}<span>{o.ev.busy ? t("calBusy") : o.ev.title || t("untitled")}</span>{#if !o.allDay}<small>{fmtTime(o.startMs)}</small>{/if}
          </button>
        {/each}
        {#if list.length <= MAX}
          {#each tl.slice(0, tl.length > room ? Math.max(0, room - 1) : room) as tk (tk.key)}<div class="kmt"><TaskChip item={tk} /></div>{/each}
        {/if}
        {#if hidden}<button class="more" onclick={() => store.go({ kind: "calendar", mode: "day", date: d })}>{t("calMore", String(hidden))}</button>{/if}
      </div>
    {/each}
  {/each}
</div>

<style>
  .kmg{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:1.625rem repeat(var(--rows),minmax(0,1fr));flex:1;min-height:0;border-left:1px solid var(--gl,var(--line));margin-bottom:1.125rem;--gl:color-mix(in srgb,var(--ink) 9%,transparent)}
  .kmh{font-size:0.75rem;font-weight:600;color:var(--muted);padding:0.25rem 0.5rem;border-bottom:1px solid var(--gl);text-align:right}
  .kmc{border-right:1px solid var(--gl);border-bottom:1px solid var(--gl);padding:0.25rem 0.3125rem;display:flex;flex-direction:column;gap:2px;min-height:0;overflow:hidden;font-size:0.75rem;user-select:none}
  .kmc.weekend{background:color-mix(in srgb,var(--ink) 2.5%,transparent)}
  .kmc.picked{background:color-mix(in srgb,var(--accent) 14%,transparent)}
  .kmc.out .dn{color:var(--muted)}
  .kmn{display:flex;flex-direction:row-reverse;align-items:center;justify-content:space-between;font-weight:600;font-variant-numeric:tabular-nums;padding:0 2px 2px}
  .dn{min-width:1.5rem;height:1.5rem;border-radius:99px;display:grid;place-items:center;padding:0 0.25rem}
  .kmc.today .dn{background:var(--today);color:#fff}
  .wk{font-size:0.65625rem;color:var(--muted);font-weight:500}
  .kme{display:flex;align-items:center;gap:0.3125rem;white-space:nowrap;overflow:hidden;font-size:0.71875rem;border-radius:4px;padding:1px 0.25rem;min-width:0;text-align:left}
  .kme span{overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}
  .kme small{color:var(--muted);font-variant-numeric:tabular-nums}
  .kme i{width:7px;height:7px;border-radius:50%;background:var(--ec);flex:none}
  .kme.ad{background:color-mix(in srgb,var(--ec) 20%,var(--bg));color:color-mix(in srgb,var(--ec) 70%,var(--evk));font-weight:600}
  .kme.sel{background:var(--ec);color:#fff}.kme.sel small{color:#fff}.kme.sel i{background:#fff}
  @media (hover:hover) and (pointer:fine){.kme:not(.sel):hover{background:color-mix(in srgb,var(--ec) 12%,transparent)}}
  .kmt{height:1.125rem;flex:none}
  .more{font-size:0.6875rem;color:var(--muted);text-align:left;padding:0 0.25rem;font-weight:600}
  /* print (D-099): taller cells, room to write in */
  @media print{.kmg{flex:none}.kmc{min-height:7rem;overflow:visible}.kmc.today .dn{background:none;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--ink)}}
</style>
