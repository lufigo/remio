<script lang="ts">
  import { addDays, daysOf, type Occ, type TaskOcc } from "../../lib/calendar";
  import { fmtFull, fmtRange, fmtTime } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import { evLabel } from "./label";
  import TaskChip from "./TaskChip.svelte";

  let { from, occ, tasks = [] }: { from: string; occ: Occ[]; tasks?: TaskOcc[] } = $props();

  type Row = { o?: Occ; tk?: TaskOcc; ad: boolean; at: number; k: number };
  /** Days with something on them, in order; a multi-day event is listed on each of its days. */
  const groups = $derived.by(() => {
    const m = new Map<string, Occ[]>();
    for (const o of occ) {
      const [a, b] = daysOf(o);
      for (let d = a < from ? from : a; d <= b; d = addDays(d, 1)) m.set(d, [...(m.get(d) ?? []), o]);
    }
    const tm = new Map<string, TaskOcc[]>();
    for (const tk of tasks) { tm.set(tk.date, [...(tm.get(tk.date) ?? []), tk]); if (!m.has(tk.date)) m.set(tk.date, []); }
    return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([d, list]) => {
        // events and tasks in one order: all-day first, then by time (a task at the same time after the event)
        const rows: Row[] = [...list.map((o) => ({ o, ad: o.allDay, at: o.startMs, k: 0 })), ...(tm.get(d) ?? []).map((tk) => ({ tk, ad: !tk.time, at: tk.startMs, k: 1 }))];
        return { d, rows: rows.sort((x, y) => Number(y.ad) - Number(x.ad) || x.at - y.at || x.k - y.k) };
      });
  });
</script>

<div class="ag">
  {#each groups as g (g.d)}
    <section aria-label={fmtFull(g.d)}>
      <h3 class:today={g.d === store.today}>{fmtFull(g.d)}{#if g.d === store.today}<span>{t("today")}</span>{/if}</h3>
      <ul>
        {#each g.rows as r (r.o?.key ?? r.tk!.key)}
          {#if r.tk}
            {@const tk = r.tk}
            <li class="trow"><span class="tm">{tk.time ? fmtTime(tk.startMs) : t("calAllDay")}</span><span class="tc"><TaskChip item={tk} time={false} /></span><span class="cn">{tk.listName}</span></li>
          {:else}
          {@const o = r.o!}
          <li>
            <button class="row" class:sel={store.calSel?.id === o.master.id && store.calSel.rid === o.recurrenceId} style:--ec={o.ev.color ?? o.cal.color}
              aria-label={evLabel(o)} onclick={() => { store.calDraft = null; store.calSel = { id: o.master.id, rid: o.recurrenceId }; }}>
              <span class="tm">{o.allDay ? t("calAllDay") : fmtRange(o.startMs, o.endMs)}</span>
              <i></i>
              <span class="tx"><b>{o.ev.busy ? t("calBusy") : o.ev.title || t("untitled")}</b>{#if o.ev.location}<small><Icon name="mappin" size={12} />{o.ev.location}</small>{/if}</span>
              <span class="cn">{o.cal.name}</span>
            </button>
          </li>
          {/if}
        {/each}
      </ul>
    </section>
  {:else}
    <p class="empty">{t("calNoEvents")}</p>
  {/each}
</div>

<style>
  .ag{overflow:auto;flex:1;min-height:0;padding-bottom:2rem}
  h3{font-size:0.8125rem;font-weight:700;margin:1.125rem 0 0.375rem;display:flex;gap:0.5rem;align-items:center;position:sticky;top:0;background:var(--bg);padding:0.25rem 0;z-index:1}
  h3.today{color:var(--today)}
  h3 span{font-size:0.6875rem;background:var(--today);color:#fff;border-radius:99px;padding:1px 0.5rem}
  ul{list-style:none;margin:0;padding:0}
  .row{display:grid;grid-template-columns:8.5rem 0.625rem minmax(0,1fr) auto;align-items:center;gap:0.75rem;width:100%;padding:0.5rem 0.625rem;border-radius:9px;text-align:left}
  .row.sel{background:color-mix(in srgb,var(--ec) 14%,transparent)}
  @media (hover:hover) and (pointer:fine){.row:not(.sel):hover{background:var(--fill)}}
  .tm{font-size:0.8125rem;color:var(--muted);font-variant-numeric:tabular-nums}
  i{width:0.625rem;height:0.625rem;border-radius:50%;background:var(--ec)}
  .tx{display:grid;min-width:0}
  .tx b{font-weight:600;font-size:0.875rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tx small{color:var(--muted);font-size:0.75rem;display:flex;align-items:center;gap:0.25rem}
  .cn{font-size:0.75rem;color:var(--muted)}
  .trow{display:grid;grid-template-columns:8.5rem minmax(0,1fr) auto;align-items:center;gap:0.75rem;padding:0.25rem 0.625rem}
  .tc{height:1.5rem;min-width:0;font-size:0.875rem}
  .empty{color:var(--muted);padding:2rem 0}
</style>
