<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { COLORS, ICONS } from "../lib/model";
  import { store } from "../lib/store.svelte";

  const list = $derived(store.lists.find((l) => l.id === store.styleListId));
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") store.styleListId = null; }} />
{#if list}
  <div class="back" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) store.styleListId = null; }}>
    <div class="dlg" role="dialog" aria-modal="true" aria-label={`${t("look")}: ${list.name}`}>
      <h2>{t("look")}: {list.name}</h2>
      <div class="grp">{t("color")}
        <div class="sw">
          {#each COLORS as c (c)}<button class="swatch" class:sel={list.color === c} style:--c={c} aria-label={c} aria-pressed={list.color === c} onclick={() => store.setListStyle(list, { color: c })}></button>{/each}
        </div>
      </div>
      <div class="grp">{t("icon")}
        <div class="sw">
          <button class="ico" class:sel={!list.icon} aria-pressed={!list.icon} onclick={() => store.setListStyle(list, { icon: null })}>{t("noIcon")}</button>
          {#each ICONS as i (i)}<button class="ico" class:sel={list.icon === i} aria-pressed={list.icon === i} onclick={() => store.setListStyle(list, { icon: i })}>{i}</button>{/each}
        </div>
      </div>
      <button class="btn primary close" onclick={() => (store.styleListId = null)}>{t("close")}</button>
    </div>
  </div>
{/if}

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:20}
  .dlg{background:var(--bg);border-radius:16px;padding:22px;width:min(420px,92vw);display:grid;gap:14px}
  h2{font-size:18px;overflow-wrap:anywhere}
  .grp{display:grid;gap:8px;font-size:13px;color:var(--muted);font-weight:600}
  .sw{display:flex;gap:8px;flex-wrap:wrap}
  .swatch{width:28px;height:28px;border-radius:50%;background:var(--c)}
  .ico{min-width:36px;height:36px;padding:0 10px;border-radius:10px;background:var(--fill);font-size:18px;color:var(--ink);text-align:center}
  .sel{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--accent)}
  .close{justify-self:start}
</style>
