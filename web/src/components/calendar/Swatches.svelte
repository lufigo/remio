<script lang="ts">
  import { CAL_COLORS } from "../../lib/calendar";
  import { t } from "../../lib/i18n.svelte";
  import Icon from "../Icon.svelte";

  /** The colour of a calendar. A name such as "blue" (the server's default) marks the first swatch. */
  let { value, onpick }: { value: string; onpick: (c: string) => void } = $props();
  const cur = $derived(value.startsWith("#") ? value.toLowerCase() : CAL_COLORS[0]);
</script>

<span class="sws" role="radiogroup" aria-label={t("calColor")}>
  {#each CAL_COLORS as c (c)}
    <button type="button" role="radio" aria-checked={cur === c} aria-label={c} style:--c={c} onclick={() => onpick(c)}>{#if cur === c}<Icon name="check" size={11} />{/if}</button>
  {/each}
</span>

<style>
  .sws{margin-left:auto;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:0.375rem}
  button{width:20px;height:20px;border-radius:50%;background:var(--c);color:#fff;display:grid;place-items:center}
  button :global(.i){stroke-width:3.2}
  button[aria-checked=true]{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--c)}
  @media (pointer:coarse){button{width:28px;height:28px}}
</style>
