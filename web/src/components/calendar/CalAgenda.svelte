<script lang="ts">
  import { addDays, daysOf, type Occ, type TaskOcc } from "../../lib/calendar";
  import { fmtFull, fmtDayLong, fmtTime, locale } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import { evLabel } from "./label";
  import { safeUrl, serviceName } from "./links";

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
  /** "Dnes · pondělí 21. prosince"; another year is written out. */
  function heading(d: string) {
    const long = d.slice(0, 4) === store.today.slice(0, 4) ? fmtDayLong(d) : fmtFull(d);
    const word = d === store.today ? t("today") : d === addDays(store.today, 1) ? t("calTomorrow") : null;
    return word ? `${word} · ${long.charAt(0).toLocaleLowerCase(locale())}${long.slice(1)}` : long;
  }
  const where = (o: Occ) => [o.ev.conferenceUrl ? (serviceName(o.ev.conferenceUrl) ?? t("calVideo")) : "", o.ev.location].filter(Boolean).join(" · ");
  const open = (o: Occ) => { store.calDraft = null; store.calSel = { id: o.master.id, rid: o.recurrenceId }; };
  function openTask(id: string) { store.calSel = null; store.calShareId = null; store.selectedId = id; }
</script>

<div class="ag">
  <div class="col">
    {#each groups as g (g.d)}
      <section aria-label={fmtFull(g.d)}>
        <h3 class:today={g.d === store.today}>{heading(g.d)}</h3>
        <ul>
          {#each g.rows as r (r.o?.key ?? r.tk!.key)}
            {#if r.tk}
              {@const tk = r.tk}
              {@const done = !!tk.task.completedAt}
              <li class="row">
                <span class="tm">{#if tk.time}<b>{fmtTime(tk.startMs)}</b>{:else}<small>{t("calAllDay")}</small>{/if}</span>
                <button class="ck" class:done role="checkbox" aria-checked={done} aria-label={`${t("completed")}: ${tk.task.title || t("untitled")}`} style:--lc={tk.color} onclick={() => store.toggleDone(tk.task)}>{#if done}<Icon name="check" size={11} />{/if}</button>
                <button class="tx" class:done onclick={() => openTask(tk.task.id)}><b>{tk.task.title || t("untitled")}</b><small>{t("calTaskOf", tk.listName)}</small></button>
              </li>
            {:else}
              {@const o = r.o!}
              {@const join = safeUrl(o.ev.conferenceUrl)}
              <li class="row ev" class:sel={store.calSel?.id === o.master.id && store.calSel.rid === o.recurrenceId} style:--ec={o.ev.color ?? o.cal.color}>
                <button class="hit" data-ev={`${o.master.id}|${o.recurrenceId ?? ""}`} aria-label={evLabel(o)} onclick={() => open(o)}></button>
                <span class="tm">{#if o.allDay}<small>{t("calAllDay")}</small>{:else}<b>{fmtTime(o.startMs)}</b><small>{fmtTime(o.endMs)}</small>{/if}</span>
                <i class="bar"></i>
                <span class="tx"><b>{o.ev.busy ? t("calBusy") : o.ev.title || t("untitled")}</b>{#if where(o)}<small>{where(o)}</small>{/if}</span>
                {#if join}<a class="join" href={join} target="_blank" rel="noopener noreferrer"><Icon name="video" size={14} />{t("calJoin")}</a>{/if}
              </li>
            {/if}
          {/each}
        </ul>
      </section>
    {:else}
      <p class="empty">{t("calNoEvents")}</p>
    {/each}
  </div>
</div>

<style>
  .ag{overflow:auto;flex:1;min-height:0;margin:0 -1.25rem;padding:0 1.25rem 2rem;background:var(--side);border-top:1px solid var(--line)}
  .col{max-width:42rem;margin:0 auto}
  h3{font-size:0.75rem;font-weight:700;color:var(--muted);margin:0;padding:0.875rem 0.5rem 0.375rem;position:sticky;top:0;background:var(--side);z-index:2}
  ul{list-style:none;margin:0;padding:0;background:var(--bg);border:1px solid var(--line);border-radius:12px;overflow:hidden}
  .row{position:relative;display:flex;align-items:center;gap:0.625rem;min-height:2.75rem;padding:0.375rem 0.75rem}
  .row+.row{border-top:1px solid var(--line)}
  .hit{position:absolute;inset:0;width:100%}
  .hit:focus-visible{outline-offset:-2px}
  .row.sel{background:color-mix(in srgb,var(--ec) 14%,var(--bg))}
  @media (hover:hover) and (pointer:fine){.ev:not(.sel):hover{background:var(--fill)}}
  .tm{display:grid;justify-items:end;width:3.25rem;flex:none;font-variant-numeric:tabular-nums;line-height:1.2;pointer-events:none}
  .tm b{font-size:0.8125rem}
  .tm small{font-size:0.75rem;color:var(--muted)}
  .bar{width:3px;align-self:stretch;border-radius:2px;background:var(--ec);flex:none;pointer-events:none}
  .tx{display:grid;min-width:0;flex:1;line-height:1.3}
  span.tx,.tm{position:relative}
  span.tx{pointer-events:none}
  .tx b{font-weight:500;font-size:0.875rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tx small{color:var(--muted);font-size:0.75rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  button.tx{text-align:left}
  .tx.done b{text-decoration:line-through;color:var(--muted)}
  .ck{position:relative;width:16px;height:16px;border-radius:5px;box-shadow:inset 0 0 0 1.5px var(--lc);display:grid;place-items:center;flex:none;color:#fff}
  .ck::before{content:"";position:absolute;inset:-8px}
  .ck.done{background:var(--lc)}
  .join{position:relative;display:inline-flex;align-items:center;gap:0.3125rem;border:1px solid var(--line);border-radius:99px;padding:0.25rem 0.75rem;font-size:0.75rem;font-weight:600;color:var(--ink);background:var(--bg);text-decoration:none;flex:none}
  .empty{color:var(--muted);padding:2rem 0.5rem}
  @media (max-width:760px){.ag{margin:0 -0.75rem;padding:0 0.75rem 2rem}}
  @media print{.ag{margin:0;padding:0;background:none;border:0;overflow:visible}}
</style>
