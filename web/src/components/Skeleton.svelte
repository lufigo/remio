<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  const widths = [72, 58, 84, 46, 66, 52];
</script>

<!-- shows after a short delay, so a fast load never flashes it -->
<div class="wrap" role="status" aria-busy="true">
  <span class="sr">{t("loading")}</span>
  <div class="app pulse" aria-hidden="true">
    <div class="side">
      <i class="bar" style:width="56px" style:height="18px"></i>
      <i class="bar" style:height="36px"></i>
      <div class="tiles">{#each [0, 1, 2, 3, 4] as n (n)}<i class="bar tile" class:wide={n === 4}></i>{/each}</div>
      <i class="bar" style:width="90px" style:height="12px"></i>
      {#each [0, 1, 2] as n (n)}<i class="bar" style:height="30px" style:width="{88 - n * 14}%"></i>{/each}
    </div>
    <div class="main">
      <i class="bar" style:width="180px" style:height="32px"></i>
      <i class="bar" style:height="38px"></i>
      {#each widths as w, n (n)}
        <div class="row"><i class="bar dot"></i><i class="bar" style:width="{w}%" style:height="16px"></i></div>
      {/each}
    </div>
  </div>
</div>

<style>
  .wrap{height:100%;opacity:0;animation:in 200ms var(--ease-out) 150ms forwards}
  .side{background:var(--side);border-right:1px solid var(--line);padding:16px 14px;display:flex;flex-direction:column;gap:10px}
  .main{padding:24px 28px;display:flex;flex-direction:column;gap:14px}
  .bar{display:block;background:var(--line);border-radius:9px}
  .tiles{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .tile{height:68px;border-radius:12px}
  .tile.wide{grid-column:span 2}
  .row{display:flex;align-items:center;gap:12px;padding:8px 10px}
  .dot{width:22px;height:22px;border-radius:50%;flex:none}
  .pulse{animation:pulse 1.6s ease-in-out infinite}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  @keyframes in{to{opacity:1}}
  @keyframes pulse{50%{opacity:.55}}
  @media (prefers-reduced-motion:reduce){.pulse{animation:none}}
</style>
