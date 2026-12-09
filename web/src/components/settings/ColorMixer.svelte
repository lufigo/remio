<script lang="ts">
  import { t } from "../../lib/i18n.svelte";
  import { OPTION_COLORS } from "../../lib/props";

  // Color mixer: a palette for the common colors and hue, saturation and lightness sliders for any other.
  let { value, onchange }: { value: string | null; onchange: (c: string | null) => void } = $props();

  const hex2hsl = (h: string): [number, number, number] => {
    const n = parseInt(h.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, Math.round(l * 100)];
    const s = d / (1 - Math.abs(2 * l - 1));
    const hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [Math.round(((hh * 60) + 360) % 360), Math.round(s * 100), Math.round(l * 100)];
  };
  const hsl2hex = (h: number, s: number, l: number) => {
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
    return `#${f(0)}${f(8)}${f(4)}`;
  };
  const hsl = $derived(value ? hex2hsl(value) : ([210, 80, 50] as [number, number, number]));
  const set = (i: 0 | 1 | 2, v: number) => { const x = [...hsl] as [number, number, number]; x[i] = v; onchange(hsl2hex(x[0], x[1], x[2])); };
</script>

<div class="mixer">
  <div class="pal" role="group" aria-label={t("spPalette")}>
    <button type="button" class="sw none" class:on={!value} title={t("spNoColor")} aria-label={t("spNoColor")} onclick={() => onchange(null)}></button>
    {#each OPTION_COLORS as c (c)}<button type="button" class="sw" class:on={value === c} style:background={c} aria-label={c} onclick={() => onchange(c)}></button>{/each}
  </div>
  <label>{t("spHue")}<input type="range" class="hue" min="0" max="360" value={hsl[0]} oninput={(e) => set(0, +e.currentTarget.value)} /></label>
  <label>{t("spSat")}<input type="range" min="0" max="100" value={hsl[1]} style:background="linear-gradient(90deg, {hsl2hex(hsl[0], 0, hsl[2])}, {hsl2hex(hsl[0], 100, hsl[2])})" oninput={(e) => set(1, +e.currentTarget.value)} /></label>
  <label>{t("spLight")}<input type="range" min="5" max="95" value={hsl[2]} style:background="linear-gradient(90deg, #000, {hsl2hex(hsl[0], hsl[1], 50)}, #fff)" oninput={(e) => set(2, +e.currentTarget.value)} /></label>
  <span class="hex"><span class="prev" style:background={value ?? "transparent"}></span>{value ?? t("spNoColor")}</span>
</div>

<style>
  .mixer{display:grid;gap:0.5rem;padding:0.625rem;border:1px solid var(--line);border-radius:0.625rem;background:var(--bg);width:15rem}
  .pal{display:flex;flex-wrap:wrap;gap:0.375rem}
  .sw{width:1.375rem;height:1.375rem;border-radius:50%;border:2px solid transparent;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}
  .sw.on{border-color:var(--ink)}
  .sw.none{background:linear-gradient(135deg,transparent 46%,var(--red) 46% 54%,transparent 54%)}
  label{display:grid;grid-template-columns:4.5rem 1fr;align-items:center;gap:0.5rem;font-size:0.75rem;color:var(--muted)}
  input[type=range]{appearance:none;height:0.625rem;border-radius:0.3125rem;padding:0;border:0}
  input[type=range]::-webkit-slider-thumb{appearance:none;width:1rem;height:1rem;border-radius:50%;background:#fff;border:2px solid var(--ink)}
  input[type=range]::-moz-range-thumb{width:0.875rem;height:0.875rem;border-radius:50%;background:#fff;border:2px solid var(--ink)}
  .hue{background:linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)}
  .hex{display:flex;align-items:center;gap:0.5rem;font-size:0.75rem;color:var(--muted);font-variant-numeric:tabular-nums}
  .prev{width:1rem;height:1rem;border-radius:0.25rem;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}
</style>
