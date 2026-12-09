<script lang="ts">
  // Module switcher in the sidebar header (D-054): click the logo and name to switch between Tasks and Notes.
  import { t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  let { current }: { current: "tasks" | "notes" } = $props();
  let open = $state(false);
  const items = [
    { id: "tasks", icon: "check", color: "#0071e3", view: { kind: "smart", smart: "today" } },
    { id: "notes", icon: "file", color: "#0f8b8d", view: { kind: "notes", page: "note", id: null } },
  ] as const;
  function pick(v: (typeof items)[number]["view"]) { open = false; store.go(v); }
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") open = false; }} />

<div class="wrap">
  <button class="b" class:open aria-haspopup="menu" aria-expanded={open} onclick={() => (open = !open)}>
    <span class="logo"><Icon name="check" size={14} /></span>remio<span class="mod">· {t(`mod_${current}` as never)}</span><Icon name="chevdown" size={16} />
  </button>
  {#if open}
    <div class="back" role="presentation" onclick={() => (open = false)}></div>
    <div class="menu2" role="menu" aria-label={t("modules")}>
      {#each items as it (it.id)}
        <button class="item" class:cur={it.id === current} role="menuitem" onclick={() => pick(it.view)}>
          <span class="bd" style:background={it.color}><Icon name={it.icon} size={18} /></span>
          <span><b>{t(`mod_${it.id}` as never)}</b><small>{t(`mod_${it.id}Hint` as never)}</small></span>
          {#if it.id === current}<Icon name="check" size={18} />{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .wrap{position:relative;margin:0 0 0.75rem}
  .b{display:flex;align-items:center;gap:0.5rem;font-weight:700;font-size:1.0625rem;letter-spacing:-.02em;padding:0.375rem 0.5rem;border-radius:10px;margin-left:-0.25rem}
  .b:hover,.b.open{background:var(--fill)}
  .b .logo :global(.i){stroke-width:2.6}
  .b > :global(.i){color:var(--muted);width:16px;height:16px}
  .mod{font-weight:500;font-size:0.8125rem;color:var(--muted);letter-spacing:0;margin-left:-0.125rem}
  @starting-style{.menu2{opacity:0;transform:scale(.96)}}
  .b > :global(.i){transition:transform 160ms var(--ease-out)}
  .b.open > :global(.i){transform:rotate(180deg)}
  @media (prefers-reduced-motion:reduce){@starting-style{.menu2{transform:none}}.b.open > :global(.i){transform:none}}
  .back{position:fixed;inset:0;z-index:8}
  .menu2{transform-origin:top left;transition:opacity 125ms var(--ease-out),transform 125ms var(--ease-out);position:absolute;top:2.75rem;left:0;width:16rem;background:var(--bg);border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.16),0 0 0 1px var(--line);padding:0.375rem;z-index:9}
  .item{display:flex;align-items:center;gap:0.75rem;width:100%;text-align:left;padding:0.5625rem 0.625rem;border-radius:10px}
  .item:hover,.item.cur{background:var(--fill)}
  .bd{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;color:#fff;flex:none}
  .item b{display:block;font-size:0.875rem;font-weight:600}
  .item small{display:block;font-size:0.75rem;color:var(--muted)}
  .item > :global(.i){margin-left:auto;color:var(--accent)}
</style>
