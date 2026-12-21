<script lang="ts">
  import { DEFAULT_HOURS, type WeekHours } from "../../lib/bookings.svelte";
  import { addDays } from "../../lib/calendar";
  import { fmtWeekdayShort } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";

  /** Working hours of a week as ranges on a day's axis (design "Volný čas"): drag the ends, click a free place for another range. */
  let { hours, onchange }: { hours: WeekHours; onchange: (h: WeekHours) => void } = $props();
  type Day = "1" | "2" | "3" | "4" | "5" | "6" | "7";
  const DAYS: Day[] = ["1", "2", "3", "4", "5", "6", "7"];
  const STEP = 15;
  // 2024-01-01 was a Monday
  const dayName = (d: Day) => fmtWeekdayShort(addDays("2024-01-01", +d - 1));
  const min = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
  const str = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const short = (s: string) => s.replace(/^0/, "");
  // 6:00 to 22:00, wider when a range reaches outside
  const all = $derived(Object.values(hours).flat());
  const from = $derived(Math.floor(Math.min(360, ...all.map((r) => min(r[0]))) / 60) * 60);
  const to = $derived(Math.ceil(Math.max(1320, ...all.map((r) => min(r[1]))) / 60) * 60);
  const pct = (m: number) => ((m - from) / (to - from)) * 100;
  const ticks = $derived(Array.from({ length: Math.floor((to - from) / 120) + 1 }, (_, i) => from + i * 120));

  let drag = $state<{ d: Day; i: number; end: 0 | 1; value: number; track: HTMLElement } | null>(null);
  const ranges = (d: Day): [string, string][] => (hours[d] ?? []).map((r, i) => (drag?.d === d && drag.i === i ? (drag.end ? [r[0], str(drag.value)] : [str(drag.value), r[1]]) : r));
  /** The end stays inside the day and between its neighbours. */
  function clamp(d: Day, i: number, end: 0 | 1, m: number) {
    const rs = hours[d]!;
    const lo = end ? min(rs[i]![0]) + STEP : i ? min(rs[i - 1]![1]) : 0;
    const hi = end ? (rs[i + 1] ? min(rs[i + 1]![0]) : 1425) : min(rs[i]![1]) - STEP;
    return Math.max(lo, Math.min(hi, Math.round(m / STEP) * STEP));
  }
  function set(d: Day, rs: [string, string][]) {
    const h: WeekHours = { ...hours };
    if (rs.length) h[d] = rs; else delete h[d];
    onchange(h);
  }
  function setEnd(d: Day, i: number, end: 0 | 1, m: number) {
    const v = str(clamp(d, i, end, m));
    if (v === hours[d]![i]![end]) return;
    set(d, hours[d]!.map((r, k) => (k === i ? (end ? [r[0], v] : [v, r[1]]) : r)));
  }
  const at = (e: { clientX: number }, track: HTMLElement) => { const r = track.getBoundingClientRect(); return from + ((e.clientX - r.left) / r.width) * (to - from); };
  function down(e: PointerEvent, d: Day, i: number, end: 0 | 1) {
    if (e.button !== 0) return;
    const h = e.currentTarget as HTMLElement;
    h.setPointerCapture(e.pointerId);
    drag = { d, i, end, value: min(hours[d]![i]![end]), track: h.closest<HTMLElement>(".track")! };
  }
  function move(e: PointerEvent) { if (drag) drag.value = clamp(drag.d, drag.i, drag.end, at(e, drag.track)); }
  function up() { const x = drag; drag = null; if (x) setEnd(x.d, x.i, x.end, x.value); }
  function keys(e: KeyboardEvent, d: Day, i: number, end: 0 | 1) {
    const step = e.key === "ArrowRight" || e.key === "ArrowUp" ? STEP : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -STEP : 0;
    if (step) { e.preventDefault(); setEnd(d, i, end, min(hours[d]![i]![end]) + step); }
    else if ((e.key === "Delete" || e.key === "Backspace") && hours[d]!.length > 1) { e.preventDefault(); set(d, hours[d]!.filter((_, k) => k !== i)); }
  }
  /** An hour around the click, as far as the neighbours let it. */
  function add(d: Day, m: number) {
    const rs = hours[d] ?? [];
    const lo = Math.max(0, ...rs.filter((r) => min(r[1]) <= m).map((r) => min(r[1])));
    const hi = Math.min(1425, ...rs.filter((r) => min(r[0]) > m).map((r) => min(r[0])));
    const a = Math.max(lo, Math.min(Math.floor(m / 60) * 60, hi - 60)), b = Math.min(hi, a + 60);
    if (b - a < STEP || rs.length >= 4) return;
    set(d, [...rs, [str(a), str(b)] as [string, string]].sort((x, y) => (x[0] < y[0] ? -1 : 1)));
  }
  /** The free place a keyboard user's new range goes to: after the last one, else before the first. */
  const spot = (d: Day) => { const rs = hours[d]!; const last = min(rs.at(-1)![1]); return last <= 1320 ? last + 60 : min(rs[0]![0]) - 60; };
</script>

<div class="wh">
  <div class="axis" aria-hidden="true">{#each ticks as m (m)}<span style:left={`${pct(m)}%`}>{m / 60}:00</span>{/each}</div>
  {#each DAYS as d (d)}
    {@const rs = ranges(d)}
    <div class="row">
      <input class="sw" type="checkbox" role="switch" aria-label={dayName(d)} checked={rs.length > 0} onchange={(e) => set(d, e.currentTarget.checked ? [DEFAULT_HOURS["1"]![0]!] : [])} />
      <span class="dn">{dayName(d)}</span>
      <div class="track" role="presentation" onclick={(e) => { if (rs.length && e.target === e.currentTarget) add(d, at(e, e.currentTarget)); }}>
        {#each rs as r, i (i)}
          <div class="block" style:left={`${pct(min(r[0]))}%`} style:width={`${pct(min(r[1])) - pct(min(r[0]))}%`}>
            {#each [0, 1] as const as end (end)}
              <button type="button" class="h h{end}" role="slider" aria-label={t(end ? "bk_to" : "bk_from", dayName(d))} aria-valuemin={from} aria-valuemax={to} aria-valuenow={min(r[end])} aria-valuetext={short(r[end])}
                onpointerdown={(e) => down(e, d, i, end)} onpointermove={move} onpointerup={up} onpointercancel={() => (drag = null)} onkeydown={(e) => keys(e, d, i, end)}></button>
            {/each}
            <span>{short(r[0])} – {short(r[1])}</span>
          </div>
        {:else}<span class="off">{t("bk_dayOff")}</span>{/each}
      </div>
      {#if rs.length}
        <span class="extra">
          {#if rs.length > 1}<button type="button" aria-label={t("bk_removeRange", dayName(d))} title={t("bk_removeRange", dayName(d))} onclick={() => set(d, hours[d]!.slice(0, -1))}>−</button>{/if}
          {#if rs.length < 4}<button type="button" aria-label={t("bk_addRange", dayName(d))} title={t("bk_addRange", dayName(d))} onclick={() => add(d, spot(d))}>+</button>{/if}
        </span>
      {:else}<span class="extra"></span>{/if}
    </div>
  {/each}
</div>

<style>
  .wh{padding:0.5rem 0.75rem 0.25rem}
  .axis{position:relative;height:1rem;margin:0 3.25rem 0.25rem 5.25rem;font-size:0.625rem;color:var(--muted);font-variant-numeric:tabular-nums}
  .axis span{position:absolute;transform:translateX(-50%)}
  .row{display:grid;grid-template-columns:2.375rem 2.25rem minmax(0,1fr) 2.75rem;gap:0.25rem;align-items:center;padding:0.375rem 0}
  .row+.row{border-top:1px solid var(--line)}
  .dn{font-size:0.8125rem;text-align:center}
  .sw{appearance:none;-webkit-appearance:none;width:34px;height:20px;border-radius:99px;background:var(--fill);border:0;padding:0;position:relative;cursor:pointer;box-shadow:inset 0 0 0 1px var(--line)}
  .sw::after{content:"";position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform 180ms var(--ease-out)}
  .sw:checked{background:var(--accent)}
  .sw:checked::after{transform:translateX(14px)}
  .track{position:relative;height:1.75rem;border-radius:7px;background:var(--fill);cursor:copy}
  .off{position:absolute;left:0.5rem;top:0;line-height:1.75rem;font-size:0.75rem;color:var(--muted);pointer-events:none}
  .track:has(.off){cursor:default}
  .block{position:absolute;top:0;bottom:0;border-radius:7px;background:var(--accent);color:#fff;cursor:default;container-type:inline-size}
  @container (max-width:4.5rem){.block span{display:none}}
  .block span{position:absolute;inset:0;display:grid;place-items:center;font-size:0.6875rem;font-weight:600;white-space:nowrap;overflow:hidden;pointer-events:none;font-variant-numeric:tabular-nums}
  .h{position:absolute;top:0;bottom:0;width:0.75rem;cursor:ew-resize;touch-action:none;z-index:1}
  .h0{left:-0.25rem}
  .h1{right:-0.25rem}
  .h::after{content:"";position:absolute;left:50%;top:25%;bottom:25%;width:3px;margin-left:-1.5px;border-radius:2px;background:color-mix(in srgb,#fff 75%,transparent)}
  .extra{display:flex;justify-content:flex-end;gap:2px}
  .extra button{width:1.25rem;height:1.5rem;border-radius:6px;color:var(--muted);font-size:0.875rem;text-align:center}
  @media (hover:hover) and (pointer:fine){.extra button:hover{background:var(--fill)}}
  @media (pointer:coarse){.track{height:2.75rem}.off{line-height:2.75rem}.h{width:1.75rem}.h0{left:-0.875rem}.h1{right:-0.875rem}.extra button{height:2.75rem}}
  @media (max-width:600px){.axis span:nth-child(even){display:none}}
</style>
