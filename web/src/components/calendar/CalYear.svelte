<script lang="ts">
  import { addDays, daysOf, firstDay, weekStart, type Occ } from "../../lib/calendar";
  import { fmtMonth, fmtWeekdayNarrow, locale } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";

  let { year, occ }: { year: string; occ: Occ[] } = $props();
  const first = $derived(firstDay(locale()));
  const months = $derived(Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}-01`));
  const busy = $derived.by(() => {
    const s = new Set<string>();
    for (const o of occ) { const [a, b] = daysOf(o); for (let d = a; d <= b; d = addDays(d, 1)) s.add(d); }
    return s;
  });
  const grid = (m: string) => { const a = weekStart(m, first); return Array.from({ length: 42 }, (_, i) => addDays(a, i)); };
</script>

<div class="yr">
  {#each months as m (m)}
    {@const days = grid(m)}
    <section aria-label={fmtMonth(m)}>
      <button class="mt" class:cur={m.slice(0, 7) === store.today.slice(0, 7)} onclick={() => store.go({ kind: "calendar", mode: "month", date: m })}>{fmtMonth(m)}</button>
      <div class="g">
        {#each days.slice(0, 7) as d (d)}<span class="dn">{fmtWeekdayNarrow(d)}</span>{/each}
        {#each days as d (d)}
          {#if d.slice(0, 7) === m.slice(0, 7)}
            <button class:today={d === store.today} class:has={busy.has(d)} aria-label={`${d}${busy.has(d) ? `, ${t("calHasEvents")}` : ""}`}
              onclick={() => store.go({ kind: "calendar", mode: "day", date: d })}>{+d.slice(8)}</button>
          {:else}<span></span>{/if}
        {/each}
      </div>
    </section>
  {/each}
</div>

<style>
  .yr{display:grid;grid-template-columns:repeat(auto-fill,minmax(13rem,1fr));gap:1.5rem 1.75rem;overflow:auto;flex:1;min-height:0;padding-bottom:2rem;align-content:start}
  .mt{font-weight:700;font-size:0.9375rem;margin:0 0 0.375rem 0.25rem;color:var(--today)}
  .mt:not(.cur){color:var(--ink)}
  .g{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;font-size:0.71875rem;font-variant-numeric:tabular-nums}
  .g>*{height:1.625rem;display:grid;place-items:center;border-radius:99px}
  .dn{color:var(--muted);font-weight:600;font-size:0.625rem}
  .has{font-weight:700}
  .has:not(.today){background:color-mix(in srgb,var(--accent) 12%,transparent)}
  .today{background:var(--today);color:#fff;font-weight:700}
</style>
