<script lang="ts">
  import { addDays, daysOf, isoWeek, type Occ } from "../../lib/calendar";
  import { fmtTime, fmtWeekdayShort } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import { evLabel } from "./label";

  let { days, month, occ }: { days: string[]; month: string; occ: Occ[] } = $props();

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
  const open = (o: Occ) => { store.calDraft = null; store.calSel = { id: o.master.id, rid: o.recurrenceId }; };
  function newOn(d: string) {
    if (!store.defaultCalendar) return;
    store.calSel = null;
    store.calDraft = { start: d, end: addDays(d, 1), allDay: true, calendarId: store.defaultCalendar.id, title: "" };
  }
</script>

<div class="kmg" style:--rows={weeks.length} role="grid" aria-label={t("calGrid")}>
  {#each weeks[0]! as d (d)}<div class="kmh" role="columnheader">{fmtWeekdayShort(d)}</div>{/each}
  {#each weeks as w (w[0])}
    {#each w as d, i (d)}
      {@const list = byDay.get(d) ?? []}
      <div class="kmc" class:out={d.slice(0, 7) !== month.slice(0, 7)} class:today={d === store.today} role="gridcell" tabindex="-1" ondblclick={() => newOn(d)}>
        <div class="kmn">
          <button class="dn" aria-label={d} aria-current={d === store.today ? "date" : undefined} onclick={() => store.go({ kind: "calendar", mode: "day", date: d })}>{+d.slice(8)}</button>
          {#if i === 0}<span class="wk">{isoWeek(d)}</span>{/if}
        </div>
        {#each list.slice(0, list.length > MAX ? MAX - 1 : MAX) as o (o.key)}
          <button class="kme" class:ad={o.allDay} class:sel={store.calSel?.id === o.master.id && store.calSel.rid === o.recurrenceId} style:--ec={o.ev.color ?? o.cal.color}
            aria-label={evLabel(o)} onclick={() => open(o)}>
            {#if !o.allDay}<i></i>{/if}<span>{o.ev.busy ? t("calBusy") : o.ev.title || t("untitled")}</span>{#if !o.allDay}<small>{fmtTime(o.startMs)}</small>{/if}
          </button>
        {/each}
        {#if list.length > MAX}<button class="more" onclick={() => store.go({ kind: "calendar", mode: "day", date: d })}>{t("calMore", String(list.length - MAX + 1))}</button>{/if}
      </div>
    {/each}
  {/each}
</div>

<style>
  .kmg{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:1.625rem repeat(var(--rows),minmax(0,1fr));flex:1;min-height:0;border-left:1px solid var(--gl,var(--line));margin-bottom:1.125rem;--gl:color-mix(in srgb,var(--ink) 9%,transparent)}
  .kmh{font-size:0.75rem;font-weight:600;color:var(--muted);padding:0.25rem 0.5rem;border-bottom:1px solid var(--gl);border-right:1px solid var(--gl)}
  .kmc{border-right:1px solid var(--gl);border-bottom:1px solid var(--gl);padding:0.25rem 0.3125rem;display:flex;flex-direction:column;gap:2px;min-height:0;overflow:hidden;font-size:0.75rem}
  .kmc.out{background:color-mix(in srgb,var(--ink) 2%,transparent)}
  .kmc.out .dn{color:var(--muted)}
  .kmn{display:flex;align-items:center;justify-content:space-between;font-weight:600;font-variant-numeric:tabular-nums;padding:0 2px 2px}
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
  .more{font-size:0.6875rem;color:var(--muted);text-align:left;padding:0 0.25rem;font-weight:600}
</style>
