<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import type { Task } from "../lib/model";
  import type { RepeatRule } from "../lib/recurrence";
  import { store } from "../lib/store.svelte";

  let { task }: { task: Task } = $props();
  const rule = $derived(task.rule);
  // the parent remounts this component per task, so a fresh "custom" choice starts closed
  let customOpen = $state(false);

  const preset = $derived.by(() => {
    if (!rule) return task.recurring ? "custom" : "none";
    if (customOpen || rule.weekdays?.length || (rule.interval !== 1 && !(rule.freq === "week" && rule.interval === 2))) return "custom";
    return rule.freq === "week" && rule.interval === 2 ? "biweek" : rule.freq;
  });
  const dayOf = () => Number((task.remindDate ?? store.today).slice(8, 10));

  /** Writes the rule; a repeating task needs a date, so a missing one becomes today. */
  function save(r: RepeatRule | null) {
    store.setFields(task, r ? { repeat_rule: r, ...(task.remindDate ? {} : { remind_date: store.today }) } : { repeat_rule: null });
  }
  function choose(v: string) {
    customOpen = v === "custom";
    if (v === "none") return save(null);
    const keep = { mode: rule?.mode ?? "schedule", end: rule?.end ?? { type: "never" } } as const;
    if (v === "custom") return save({ freq: rule?.freq ?? "week", interval: rule?.interval ?? 1, ...(rule?.weekdays ? { weekdays: rule.weekdays } : {}), ...keep });
    const freq = (v === "biweek" ? "week" : v) as RepeatRule["freq"];
    save({ freq, interval: v === "biweek" ? 2 : 1, ...(freq === "month" ? { monthday: dayOf() } : {}), ...keep });
  }
  const patch = (p: Partial<RepeatRule>) => { if (rule) { const r = { ...rule, ...p }; if (r.freq !== "week") delete r.weekdays; if (r.freq !== "month") delete r.monthday; save(r); } };
  function toggleDay(d: number) {
    const set = new Set(rule?.weekdays ?? []);
    if (set.has(d)) set.delete(d); else set.add(d);
    patch({ weekdays: [...set].sort() });
  }
  function setEnd(type: string) {
    patch({ end: type === "date" ? { type, date: task.remindDate ?? store.today } : type === "count" ? { type, count: 5 } : { type: "never" } });
  }
</script>

<div class="field">{t("repeat")}
  <select value={preset} onchange={(e) => choose(e.currentTarget.value)} aria-label={t("repeat")}>
    {#each ["none", "day", "week", "biweek", "month", "year", "custom"] as v (v)}<option value={v}>{t(`rep_${v}` as never)}</option>{/each}
  </select>

  {#if rule}
    {#if preset === "custom"}
      <div class="line">{t("every")}
        <input type="number" min="1" max="999" value={rule.interval} aria-label={t("every")}
          onchange={(e) => { const n = Math.round(Number(e.currentTarget.value)); if (n >= 1 && n <= 999) patch({ interval: n }); else e.currentTarget.value = String(rule.interval); }} />
        <select value={rule.freq} aria-label={t("unit")} onchange={(e) => patch({ freq: e.currentTarget.value as RepeatRule["freq"] })}>
          {#each ["day", "week", "month", "year"] as u (u)}<option value={u}>{t(`unit_${u}` as never)}</option>{/each}
        </select>
      </div>
      {#if rule.freq === "week"}
        <div class="days">
          {#each [1, 2, 3, 4, 5, 6, 7] as d (d)}
            <button type="button" class="day" class:on={rule.weekdays?.includes(d)} aria-pressed={!!rule.weekdays?.includes(d)} onclick={() => toggleDay(d)}>{t(`wd_${d}` as never)}</button>
          {/each}
        </div>
      {/if}
      {#if rule.freq === "month"}
        <div class="line">{t("monthday")}
          <input type="number" min="1" max="31" value={rule.monthday ?? dayOf()} aria-label={t("monthday")}
            onchange={(e) => { const n = Math.round(Number(e.currentTarget.value)); if (n >= 1 && n <= 31) patch({ monthday: n }); }} />
        </div>
      {/if}
    {/if}

    <select value={rule.mode} aria-label={t("nextOccurrence")} onchange={(e) => patch({ mode: e.currentTarget.value as RepeatRule["mode"] })}>
      <option value="schedule">{t("mode_schedule")}</option><option value="completion">{t("mode_completion")}</option>
    </select>
    <div class="line">
      <select value={rule.end.type} aria-label={t("repEnd")} onchange={(e) => setEnd(e.currentTarget.value)}>
        {#each ["never", "date", "count"] as v (v)}<option value={v}>{t(`end_${v}` as never)}</option>{/each}
      </select>
      {#if rule.end.type === "date"}
        <input type="date" value={rule.end.date} aria-label={t("end_date")} onchange={(e) => { if (e.currentTarget.value) patch({ end: { type: "date", date: e.currentTarget.value } }); }} />
      {:else if rule.end.type === "count"}
        <input type="number" min="1" max="9999" value={rule.end.count} aria-label={t("end_count")}
          onchange={(e) => { const n = Math.round(Number(e.currentTarget.value)); if (n >= 1 && n <= 9999) patch({ end: { type: "count", count: n } }); }} />
      {/if}
    </div>
  {:else if task.recurring}
    <span class="warn">{t("errRecurring")}</span>
  {/if}
</div>

<style>
  .field{display:grid;gap:6px;font-size:13px;color:var(--muted);font-weight:600}
  .field select,.field input{font-weight:400;color:var(--ink);font-size:15px}
  .line{display:flex;align-items:center;gap:8px;font-weight:400}
  .line input[type=number]{width:80px}
  .days{display:flex;gap:4px;flex-wrap:wrap}
  .day{min-width:36px;padding:6px 8px;border-radius:9px;background:var(--fill);color:var(--ink);font-weight:600;text-align:center}
  .day.on{background:var(--accent);color:var(--bg)}
  .warn{color:var(--orange);font-weight:400}
</style>
