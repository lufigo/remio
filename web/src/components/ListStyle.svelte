<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { COLORS } from "../lib/model";
  import { loadTabler, tabler } from "../lib/tabler.svelte";
  import { store } from "../lib/store.svelte";
  import { exit } from "../lib/motion";
  import { notes } from "../lib/notes.svelte";

  // the same dialog styles a task list or a notes collection
  const coll = $derived(notes.collections.find((c) => c.id === notes.styleId));
  const task = $derived(store.lists.find((l) => l.id === store.styleListId));
  const node = $derived(notes.nodes.find((n) => n.id === notes.styleId));
  const list = $derived(coll ?? (node ? { name: node.title || t("untitled"), color: node.color ?? null, icon: node.icon } : task));
  const apply = (f: { color?: string; icon?: string | null }) => { if (coll) notes.setCollectionStyle(coll, f); else if (node) notes.setNodeStyle(node, f); else if (task) store.setListStyle(task, f); };
  const close = () => { store.styleListId = null; notes.styleId = null; };
  const PAGE = 240;
  let q = $state("");
  let shown = $state(PAGE);
  let sentinel: HTMLElement | undefined = $state();
  $effect(() => { if (list) void loadTabler(); });

  // every Tabler icon, filtered by name or tag; rendered in pages that grow while the list is scrolled
  const found = $derived.by(() => {
    const all = tabler.all;
    if (!all) return [];
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return [...all].filter(([n, v]) => words.every((w) => n.includes(w) || v.tags.includes(w)));
  });
  $effect(() => { q; shown = PAGE; });
  $effect(() => {
    if (!sentinel) return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) shown += PAGE; }, { rootMargin: "200px" });
    io.observe(sentinel);
    return () => io.disconnect();
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") close(); }} />
{#if list}
  <div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dlg" out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-label={`${t("look")}: ${list.name}`}>
      <h2>{t("look")}: {list.name}</h2>
      <div class="grp">{t("color")}
        <div class="sw">
          {#each COLORS as c (c)}<button class="swatch" class:sel={list.color === c} style:--c={c} aria-label={c} aria-pressed={list.color === c} onclick={() => apply({ color: c })}></button>{/each}
        </div>
      </div>
      <div class="grp">{t("icon")}
        <div class="bar">
          <input type="search" bind:value={q} placeholder={t("filterIcons")} aria-label={t("filterIcons")} maxlength="60" />
          <button class="btn sm" class:sel={!list.icon} aria-pressed={!list.icon} onclick={() => apply({ icon: null })}>{t("noIcon")}</button>
        </div>
        <div class="count" aria-live="polite">{tabler.all ? t("iconCount", String(found.length)) : t("loading")}</div>
        <div class="icons" role="group" aria-label={t("icon")} style:--lc={list.color ?? "#8e8e93"}>
          {#each found.slice(0, shown) as [n, v] (n)}
            <button class="ico" class:sel={list.icon === n} aria-pressed={list.icon === n} title={n} aria-label={n} onclick={() => apply({ icon: n })}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">{@html v.svg}</svg>
            </button>
          {/each}
          {#if tabler.all && found.length === 0}<p class="none">{t("noIconMatch")}</p>{/if}
          <span class="end" bind:this={sentinel}></span>
        </div>
      </div>
      <button class="btn primary close" onclick={() => close()}>{t("close")}</button>
    </div>
  </div>
{/if}

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:20}
  .dlg{background:var(--bg);border-radius:16px;padding:1.375rem;width:min(560px,94vw);max-height:90vh;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;gap:0.875rem}
  h2{font-size:1.125rem;overflow-wrap:anywhere}
  .grp{display:grid;gap:0.5rem;font-size:0.8125rem;color:var(--muted);font-weight:600;min-height:0;grid-template-rows:auto auto auto minmax(0,1fr)}
  .grp:first-of-type{grid-template-rows:none}
  .sw{display:flex;gap:0.5rem;flex-wrap:wrap}
  .swatch{width:28px;height:28px;border-radius:50%;background:var(--c)}
  .bar{display:flex;gap:0.5rem}
  .bar input{flex:1}
  .count{font-weight:400;font-size:0.75rem}
  .icons{display:grid;grid-template-columns:repeat(auto-fill,minmax(2.625rem,1fr));gap:0.375rem;overflow:auto;min-height:0;max-height:min(46vh,340px);align-content:start}
  /* the icon is shown the way it will look in the sidebar: white on the list colour */
  .ico{height:42px;border-radius:10px;background:var(--lc,#0a84ff);display:grid;place-items:center;content-visibility:auto;contain-intrinsic-size:42px}
  .ico svg{fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  .sel{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--accent)}
  .none{grid-column:1/-1;font-weight:400}
  .end{grid-column:1/-1;height:1px}
  .close{justify-self:start}
</style>
