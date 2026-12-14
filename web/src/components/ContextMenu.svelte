<script lang="ts">
  import { tick } from "svelte";
  import { exit } from "../lib/motion";
  import { t } from "../lib/i18n.svelte";
  import { store, type MenuItem } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  let el: HTMLElement | undefined = $state();
  let pos = $state({ x: 0, y: 0, flipX: false, flipY: false });
  const close = () => (store.menu = null);
  // "More" swaps the menu for its rare entries, with a way back on top
  let deep = $state<MenuItem[] | null>(null);
  const shown = $derived<MenuItem[]>(deep ? [{ label: "", icon: "back", run: () => void 0 }, "sep", ...deep] : (store.menu?.items ?? []));
  const focusFirst = () => void tick().then(() => el?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true }));

  // open: keep the menu inside the viewport (flip to the other side of the cursor) and focus the first item
  $effect(() => {
    const m = store.menu;
    if (!m) return;
    deep = null;
    pos = { x: m.x, y: m.y, flipX: false, flipY: false };
    void tick().then(() => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      const flipX = m.x + r.width > innerWidth - 8, flipY = m.y + r.height > innerHeight - 8;
      pos = { x: Math.max(8, flipX ? m.x - r.width : m.x), y: Math.max(8, flipY ? m.y - r.height : m.y), flipX, flipY };
      el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    });
  });

  function key(e: KeyboardEvent) {
    const items = [...(el?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") { close(); e.stopPropagation(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Tab") close();
  }
</script>

<svelte:window onpointerdown={(e) => { if (store.menu && !el?.contains(e.target as Node)) close(); }} onblur={close} onresize={close} onhashchange={close} onkeydown={(e) => { if (store.menu) key(e); }} />
<svelte:document onscroll={close} />

{#if store.menu}
  <div class="ctx" role="menu" tabindex="-1" bind:this={el} out:exit={{ scale: 0.97, duration: 90 }} style:left="{pos.x}px" style:top="{pos.y}px"
    style:transform-origin="{pos.flipY ? 'bottom' : 'top'} {pos.flipX ? 'right' : 'left'}" oncontextmenu={(e) => e.preventDefault()}>
    {#each shown as it, n (n)}
      {#if it === "sep"}<hr />
      {:else if "more" in it}
        <button role="menuitem" aria-haspopup="menu" onclick={() => { deep = it.more; focusFirst(); }}>
          <Icon name="dots" size={18} />{t("moreActions")}<span class="go"><Icon name="chev" size={14} /></span>
        </button>
      {:else if deep && n === 0}
        <button role="menuitem" onclick={() => { deep = null; focusFirst(); }}><Icon name="back" size={18} />{t("moreActions")}</button>
      {:else}
        <button role="menuitem" class:danger={it.danger} disabled={it.disabled} onclick={() => { const run = it.run; close(); run(); }}>
          <Icon name={it.icon as never} size={18} />{it.label}{#if it.kbd}<kbd>{it.kbd}</kbd>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .ctx:focus{outline:none}
  .ctx{position:fixed;z-index:30;min-width:13.75rem;padding:0.375rem;border-radius:14px;background:color-mix(in srgb,var(--bg) 80%,transparent);backdrop-filter:blur(20px) saturate(180%);border:1px solid var(--line);box-shadow:0 10px 32px rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.08);display:grid;gap:1px;
    transition:opacity 125ms var(--ease-out),transform 125ms var(--ease-out)}
  @starting-style{.ctx{opacity:0;transform:scale(.96)}}
  button{display:flex;align-items:center;gap:0.625rem;padding:0.5rem 0.625rem;border-radius:9px;font-size:0.875rem;text-align:left;width:100%}
  button :global(.i){color:var(--muted)}
  button:disabled{opacity:.4;cursor:default}
  button.danger,button.danger :global(.i){color:var(--red)}
  @media (hover:hover) and (pointer:fine){button:not(:disabled):hover{background:var(--fill)}}
  button:focus-visible{background:var(--fill);outline:none}
  .go{margin-left:auto;display:grid}
  kbd{margin-left:auto;font:inherit;font-size:0.75rem;color:var(--muted)}
  hr{border:0;border-top:1px solid var(--line);margin:0.25rem 0.375rem}
  @media (prefers-reduced-motion:reduce){@starting-style{.ctx{transform:none}}}
  @media (prefers-reduced-transparency:reduce){.ctx{background:var(--bg);backdrop-filter:none}}
</style>
