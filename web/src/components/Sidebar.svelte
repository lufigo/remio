<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { COLORS, SMART } from "../lib/model";
  import { store } from "../lib/store.svelte";

  const TILE = { today: "#0a84ff", scheduled: "#ff375f", all: "#3a3a3c", urgent: "#ff9f0a", done: "#8e8e93" };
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
  const sync = $derived(store.syncState === "syncing" ? t("syncing") : store.syncState === "error" ? t("syncErr") : t("syncOk"));
</script>

<nav class="side" aria-label={t("sidebar")}>
  <div class="brand">remio</div>
  <input class="q" data-search type="search" bind:value={store.query} placeholder={t("searchPh")} aria-label={t("search")} maxlength="200"
    onkeydown={(e) => { if (e.key === "Escape") store.query = ""; }} />
  <div class="tiles">
    {#each SMART as k (k)}
      <button class="tile" class:cur={store.view.kind === "smart" && store.view.smart === k} style:--c={TILE[k]}
        onclick={() => store.go({ kind: "smart", smart: k })}>
        <span class="n">{store.counts[k]}</span><span class="t">{t(`smart_${k}` as never)}</span>
      </button>
    {/each}
  </div>

  <h2>{t("myLists")}</h2>
  <ul>
    {#each store.lists as l (l.id)}
      <li>
        <button class="row" class:cur={store.view.kind === "list" && store.view.id === l.id} onclick={() => store.go({ kind: "list", id: l.id })}>
          {#if l.icon}<span class="ico" aria-hidden="true">{l.icon}</span>{:else}<i class="dot" style:--c={l.color ?? "#8e8e93"}></i>{/if}<span class="name">{l.name}</span>
          {#if store.sharedLists.has(l.id)}<svg class="sh" viewBox="0 0 16 16" role="img" aria-label={t("sharedWith")}><circle cx="6" cy="5" r="2.5" /><circle cx="11.5" cy="6" r="2" /><path d="M1.5 13c0-2.5 2-4 4.5-4s4.5 1.500 4.500 4M10.500 9.200c2.500-.5 4 .8 4 3.800" /></svg>{/if}
          <span class="cnt">{store.listCounts[l.id] ?? ""}</span>
        </button>
      </li>
    {/each}
  </ul>

  <button class="row trash" class:cur={store.view.kind === "trash"} onclick={() => store.go({ kind: "trash" })}>
    <span class="name">{t("trash")}</span><span class="cnt">{store.trash.length || ""}</span>
  </button>

  {#if store.tagGroups.length}
    <h2>{t("tags")}</h2>
    <div class="tags">
      {#each store.tagGroups as g (g.key)}
        <button class="chip" class:cur={store.view.kind === "tag" && store.view.key === g.key} onclick={() => store.go({ kind: "tag", key: g.key })}>{#if g.color}<i class="dot sm" style:--c={g.color}></i>{/if}#{g.name}{#if g.count}<span>{g.count}</span>{/if}</button>
      {/each}
    </div>
  {/if}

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

  <div class="foot">
    <div class="who"><span>{store.me?.display_name}</span>
      <button class="sync" class:err={store.syncState === "error"} title={t("syncNow")} onclick={() => void store.sync()}><i></i>{sync}</button></div>
    <div class="links">
      {#if store.me?.role === "admin"}<a href="#/admin/overview">{t("admin")}</a>{/if}
      <button onclick={() => (store.settingsOpen = true)}>{t("settings")}</button>
      <button onclick={() => store.logout()}>{t("logout")}</button>
    </div>
  </div>
</nav>

<style>
  .side{background:var(--side);border-right:1px solid var(--line);padding:16px 14px;display:flex;flex-direction:column;gap:8px;overflow:auto;min-height:0}
  .q{width:100%}
  .trash{margin-top:4px}
  .tags{display:flex;flex-wrap:wrap;gap:6px}
  .dot.sm{width:8px;height:8px;align-self:center}
  .chip{padding:3px 10px;border-radius:999px;background:var(--fill);font-size:13px;display:inline-flex;gap:6px}
  .chip.cur{background:var(--accent);color:var(--bg)}
  .chip span{opacity:.7}
  .brand{font-weight:700;font-size:17px;letter-spacing:-.02em;margin:2px 4px 8px}
  .tiles{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .tile{border-radius:12px;padding:10px 12px;color:#fff;background:var(--c);display:flex;flex-direction:column;gap:10px;min-height:68px}
  .tile:last-child:nth-child(odd){grid-column:span 2}
  .tile.cur{box-shadow:0 0 0 2px var(--side),0 0 0 4px var(--c)}
  .n{font-size:22px;font-weight:700;letter-spacing:-.02em}
  .t{font-size:13px;font-weight:600}
  h2{font-size:12px;font-weight:600;color:var(--muted);margin:12px 4px 0;text-transform:uppercase;letter-spacing:.04em}
  ul{list-style:none;margin:0;padding:0;display:grid;gap:2px}
  .row{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border-radius:9px}
  .row.cur{background:var(--bg);box-shadow:0 0 0 1px var(--line);font-weight:600}
  .ico{width:12px;font-size:14px;line-height:1;flex:none;text-align:center;overflow:visible}
  .dot{width:12px;height:12px;border-radius:50%;background:var(--c);flex:none}
  .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .cnt{color:var(--muted)}
  .sh{width:14px;height:14px;fill:none;stroke:var(--muted);stroke-width:1.4;stroke-linecap:round;flex:none}
  .add{padding:8px 10px;color:var(--accent);font-weight:600}
  form{display:grid;gap:8px;padding:8px;background:var(--bg);border-radius:12px;border:1px solid var(--line)}
  .sw{display:flex;gap:6px;flex-wrap:wrap}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.sel{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--c)}
  .acts{display:flex;gap:6px}
  .foot{margin-top:auto;padding-top:12px;border-top:1px solid var(--line);display:grid;gap:6px;font-size:13px}
  .who{display:flex;justify-content:space-between;gap:8px}
  .sync{color:var(--muted);display:inline-flex;align-items:center;gap:6px}
  .sync i{width:8px;height:8px;border-radius:50%;background:var(--green)}
  .sync.err i{background:var(--red)}
  .links{display:flex;flex-wrap:wrap;gap:4px 12px;color:var(--accent)}
  .links a{color:inherit;text-decoration:none}
  @media (max-width:760px){
    .side{position:fixed;inset:0 18% 0 0;z-index:8;max-height:none;transform:translateX(-102%);transition:transform 220ms var(--ease-out);box-shadow:4px 0 24px rgba(0,0,0,.25)}
    :global(.app.navopen) .side{transform:none}
  }
  @media (max-width:760px) and (prefers-reduced-motion:reduce){.side{transition:none}}
</style>
