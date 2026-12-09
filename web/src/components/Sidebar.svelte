<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { COLORS, SMART, SMART_COLOR as TILE } from "../lib/model";
  import { collapse } from "../lib/motion";
  import { listMenu } from "../lib/menus";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";
  import ListIcon from "./ListIcon.svelte";
  import ModuleSwitch from "./ModuleSwitch.svelte";
  import SideFooter from "./SideFooter.svelte";

  const TILE_ICON = { today: "cal", scheduled: "calsched", all: "tray", urgent: "alarm", done: "check" } as const;
  let adding = $state(false);
  let name = $state("");
  let color = $state(COLORS[0]!);

  function create(e: SubmitEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    store.createList(n, color);
    name = ""; adding = false;
  }
</script>

<nav class="side" aria-label={t("sidebar")}>
  <ModuleSwitch current="tasks" />
  <button class="sbs" onclick={() => (store.globalSearch = true)}><Icon name="search" size={16} />{t("g_search")}<kbd>⌘K</kbd></button>
  <div class="tiles">
    {#each SMART as k (k)}
      <button class="tile" class:span={k === "done"} class:cur={store.view.kind === "smart" && store.view.smart === k} style:--c={TILE[k]}
        onclick={() => store.go({ kind: "smart", smart: k })}>
        <span class="top"><Icon name={TILE_ICON[k]} /><span class="n">{store.counts[k]}</span></span><span class="t">{t(`smart_${k}` as never)}</span>
      </button>
    {/each}
  </div>

  <h2>{t("myLists")}</h2>
  <ul>
    {#each store.lists as l (l.id)}
      <li out:collapse|local>
        <button class="si" class:cur={store.view.kind === "list" && store.view.id === l.id} oncontextmenu={(e) => store.openMenu(e, listMenu(l))} onclick={() => store.go({ kind: "list", id: l.id })}>
          <i class="badge" style:background={l.color ?? "#8e8e93"}><ListIcon name={l.icon} size={16} /></i>
          <span class="name">{l.name}</span>
          <span class="c">{#if store.sharedLists.has(l.id)}<span role="img" aria-label={t("sharedWith")}><Icon name="group" size={16} /></span>{/if}{store.listCounts[l.id] ?? ""}</span>
        </button>
      </li>
    {/each}
  </ul>

  <button class="si trash" class:cur={store.view.kind === "trash"} onclick={() => store.go({ kind: "trash" })}>
    <Icon name="trash" size={18} /><span class="name">{t("trash")}</span><span class="c">{store.trash.length || ""}</span>
  </button>

  {#if adding}
    <form onsubmit={create}>
      <input bind:value={name} placeholder={t("listName")} aria-label={t("listName")} maxlength="200" />
      <div class="sw">
        {#each COLORS as c (c)}
          <button type="button" class="swatch" class:sel={color === c} style:--c={c} aria-label={c} aria-pressed={color === c} onclick={() => (color = c)}></button>
        {/each}
      </div>
      <div class="acts"><button class="btn primary" type="submit">{t("create")}</button><button class="btn" type="button" onclick={() => (adding = false)}>{t("cancel")}</button></div>
    </form>
  {:else}
    <button class="add" onclick={() => (adding = true)}>+ {t("newList")}</button>
  {/if}

  {#if store.tagGroups.length}
    <h2>{t("tags")}</h2>
    <div class="chips">
      <button class="chip" class:cur={store.view.kind === "smart" && store.view.smart === "all"} onclick={() => store.go({ kind: "smart", smart: "all" })}>{t("allTags")}</button>
      {#each store.tagGroups as g (g.key)}
        <button class="chip" class:cur={store.view.kind === "tag" && store.view.key === g.key} style:--tc={g.color ?? undefined}
          onclick={() => store.go({ kind: "tag", key: g.key })}>#{g.name}{#if g.count}<span>{g.count}</span>{/if}</button>
      {/each}
    </div>
  {/if}

  <SideFooter />
</nav>

<style>
  .sbs{display:flex;align-items:center;gap:0.5rem;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:0.4375rem 0.625rem;color:var(--muted);font-size:0.875rem;margin-bottom:0.75rem;width:100%;text-align:left}
  .sbs kbd{margin-left:auto;font:inherit;font-size:0.6875rem;background:var(--fill);border-radius:5px;padding:1px 6px}
  .side{background:var(--side);border-right:1px solid var(--line);padding:1rem 0.875rem;display:flex;flex-direction:column;overflow:auto;min-height:0}
  .tiles{display:grid;grid-template-columns:1fr 1fr;gap:0.5rem}
  .tile{border-radius:12px;padding:0.625rem 0.75rem;color:#fff;background:var(--c);display:flex;flex-direction:column;gap:0.875rem;min-height:74px}
  .tile.span{grid-column:span 2;min-height:0;flex-direction:row;align-items:center;justify-content:space-between;gap:0.625rem}
  .tile.span .top{order:2;gap:0.625rem;flex-direction:row-reverse}
  .tile.span .top .n{font-size:1.25rem}
  .tile{transition:box-shadow 160ms var(--ease-out),transform 120ms var(--ease-out)}
  .tile:active{transform:scale(.97)}
  .tile.cur{box-shadow:0 0 0 2px var(--side),0 0 0 4px var(--c)}
  .top{display:flex;justify-content:space-between;align-items:center}
  .n{font-size:1.5rem;font-weight:700;letter-spacing:-.02em}
  .t{font-size:0.8125rem;font-weight:600}
  h2{font-size:0.75rem;font-weight:600;color:var(--muted);margin:1.25rem 0.375rem 0.375rem}
  ul{list-style:none;margin:0;padding:0;display:grid;gap:2px}
  li{transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out)}
  @starting-style{li{opacity:0;transform:translateY(-4px)}}
  .si{display:flex;align-items:center;gap:0.625rem;width:100%;padding:0.4375rem 0.5rem;border-radius:9px;font-size:0.875rem;font-weight:500;transition:background-color 140ms ease,transform 140ms var(--ease-out)}
  .si:active{transform:scale(.98)}
  .si.cur{background:color-mix(in srgb,var(--ink) 8%,transparent)}
  @media (hover:hover) and (pointer:fine){.si:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}}
  .trash{margin-top:0.25rem;color:var(--muted)}
  .badge{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;color:#fff;flex:none;font-style:normal}
  .badge :global(svg){stroke:#fff}
  .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
  .c{margin-left:auto;color:var(--muted);font-size:0.8125rem;font-variant-numeric:tabular-nums;display:flex;gap:0.375rem;align-items:center}
  .add{padding:0.4375rem 0.5rem;color:var(--accent);font-weight:600;font-size:0.875rem}
  form{display:grid;gap:0.5rem;padding:0.5rem;background:var(--bg);border-radius:12px;border:1px solid var(--line);margin-top:0.25rem}
  .sw{display:flex;gap:0.375rem;flex-wrap:wrap}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.sel{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--c)}
  .acts{display:flex;gap:0.375rem}
  .chips{display:flex;flex-wrap:wrap;gap:0.375rem;padding:0 0.25rem}
  .chip{background:color-mix(in srgb,var(--tc,var(--muted)) 16%,var(--bg));color:var(--tc,var(--ink));font-size:0.8125rem;font-weight:600;padding:0.3125rem 0.6875rem;border-radius:99px;display:inline-flex;gap:0.375rem}
  .chip.cur{background:var(--tc,var(--accent));color:#fff}
  .chip span{opacity:.7}
  @media (max-width:760px){
    .side{position:fixed;inset:0 18% 0 0;z-index:8;max-height:none;transform:translateX(-102%);transition:transform 220ms var(--ease-out);box-shadow:4px 0 24px rgba(0,0,0,.25)}
    :global(.app.navopen) .side{transform:none}
  }
  @media (max-width:760px) and (prefers-reduced-motion:reduce){.side{transition:none}}
  @media (prefers-reduced-motion:reduce){.si:active,.tile:active{transform:none}@starting-style{li{transform:none}}}
</style>
