<script lang="ts">
  import type { Snippet } from "svelte";
  import { t } from "../../lib/i18n.svelte";
  import { exit } from "../../lib/motion";
  import type names from "../../lib/ui-icons.json";
  import Icon from "../Icon.svelte";

  /** The window of the calendar (design "Přidat kalendář", "Nastavení kalendáře"): sections on the left, the form on the right. */
  type Tab = { id: string; label: string; icon: keyof typeof names };
  let { label, tabs, tab, title, head, onpick, onclose, children }: {
    label: string; tabs: Tab[]; tab: string; title: string; head?: Snippet; onpick: (id: string) => void; onclose: () => void; children: Snippet;
  } = $props();
  let el = $state<HTMLElement>();
  $effect(() => { if (el && !el.contains(document.activeElement)) el.focus(); });
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); onclose(); } }} />

<div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) onclose(); }}>
  <div class="dlg" bind:this={el} out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-label={label} tabindex="-1">
    <nav aria-label={label}>
      {@render head?.()}
      {#each tabs as x (x.id)}
        <button class:on={tab === x.id} aria-current={tab === x.id ? "page" : undefined} onclick={() => onpick(x.id)}><Icon name={x.icon} size={15} /><span>{x.label}</span></button>
      {/each}
    </nav>
    <div class="win">
      <h2>{title}</h2>
      {@render children()}
    </div>
    <button class="x" aria-label={t("close")} onclick={onclose}><Icon name="close" size={16} /></button>
  </div>
</div>

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.32);display:grid;place-items:center;z-index:20;transition:opacity 180ms var(--ease-out)}
  .dlg{position:relative;display:grid;grid-template-columns:11rem minmax(0,1fr);width:min(42rem,94vw);height:min(30rem,88vh);background:var(--bg);border-radius:16px;overflow:hidden;box-shadow:0 20px 48px rgba(0,0,0,.24)}
  .dlg:focus{outline:none}
  nav{background:var(--side);border-right:1px solid var(--line);padding:0.75rem 0.625rem;display:flex;flex-direction:column;gap:2px;overflow:auto}
  nav button{display:flex;align-items:center;gap:0.5rem;padding:0.375rem 0.5rem;border-radius:8px;font-size:0.8125rem;text-align:left}
  nav button :global(.i){color:var(--accent)}
  nav button.on{background:var(--accent);color:#fff}
  nav button.on :global(.i){color:#fff}
  .win{display:flex;flex-direction:column;gap:0.625rem;padding:1rem 1.125rem;overflow:auto;background:var(--side);min-height:0}
  .win>:global(*){flex:none}
  h2{font-size:1rem;margin-right:2rem}
  .x{position:absolute;right:0.625rem;top:0.75rem;width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:99px;color:var(--muted)}
  @media (hover:hover) and (pointer:fine){.x:hover{background:var(--fill)}nav button:not(.on):hover{background:var(--fill)}}
  @media (pointer:coarse){nav button{min-height:2.75rem}.x{width:2.75rem;height:2.75rem}}
  @media (max-width:600px){
    .dlg{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);height:92vh}
    nav{flex-direction:row;border-right:0;border-bottom:1px solid var(--line);padding:0.5rem}
    .x{top:4.25rem}
    nav button{flex:none}
  }

  /* shared by the forms inside */
  .win :global(.card){background:var(--bg);border:1px solid var(--line);border-radius:10px;overflow:hidden}
  .win :global(.fld){display:flex;align-items:center;gap:0.625rem;min-height:2.5rem;padding:0.3125rem 0.75rem;width:100%;font-size:0.8125rem;text-align:left}
  .win :global(.fld + .fld){border-top:1px solid var(--line)}
  .win :global(.fld > .l){color:var(--muted);flex:none;min-width:5.5rem}
  .win :global(.fld > .grow){flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .win :global(.fld input:not([type=checkbox]):not([type=radio])){flex:1;border:0;background:transparent;padding:0.25rem 0;text-align:right}
  .win :global(.fld select){margin-left:auto;border:0;background-color:transparent;max-width:14rem}
  .win :global(.fld input[type=checkbox]){flex:none;padding:0}
  .win :global(.sw){appearance:none;-webkit-appearance:none;margin-left:auto;width:38px;height:22px;border-radius:99px;background:var(--fill);border:0;position:relative;cursor:pointer;box-shadow:inset 0 0 0 1px var(--line)}
  .win :global(.sw::after){content:"";position:absolute;left:2px;top:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform 180ms var(--ease-out)}
  .win :global(.sw:checked){background:var(--accent)}
  .win :global(.sw:checked::after){transform:translateX(16px)}
  .win :global(.gl){font-size:0.6875rem;font-weight:600;color:var(--muted);margin:0 0.25rem -0.375rem}
  .win :global(.hint){font-size:0.75rem;color:var(--muted);line-height:1.4;margin:0 0.25rem}
  .win :global(.err){font-size:0.8125rem;color:var(--red);display:flex;align-items:center;gap:0.375rem;margin:0 0.25rem}
  .win :global(.acts){display:flex;justify-content:flex-end;gap:0.5rem;margin-top:auto;padding-top:0.5rem}
  .win :global(form){display:flex;flex-direction:column;gap:0.625rem;flex:1 0 auto}
  .win :global(.link){color:var(--accent);font-weight:600}
  .win :global(.danger){color:var(--red);font-weight:600}
</style>
