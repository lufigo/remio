<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { SMART } from "../lib/model";
  import { store } from "../lib/store.svelte";

  const COLORS = ["#0a84ff", "#34c759", "#ff9f0a", "#ff375f", "#af52de", "#5e5ce6", "#64d2ff", "#8e8e93"];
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
          <i class="dot" style:--c={l.color ?? "#8e8e93"}></i><span class="name">{l.name}</span>
          <span class="cnt">{store.listCounts[l.id] ?? ""}</span>
        </button>
      </li>
    {/each}
  </ul>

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
      <span class="sync" class:err={store.syncState === "error"} title={sync}><i></i>{sync}</span></div>
    <div class="links">
      {#if store.me?.role === "admin"}<a href="/admin/">{t("admin")}</a>{/if}
      <button onclick={() => store.logout()}>{t("logout")}</button>
    </div>
  </div>
</nav>

<style>
  .side{background:#f6f6f9;border-right:1px solid var(--line);padding:16px 14px;display:flex;flex-direction:column;gap:8px;overflow:auto;min-height:0}
  .brand{font-weight:700;font-size:17px;letter-spacing:-.02em;margin:2px 4px 8px}
  .tiles{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .tile{border-radius:12px;padding:10px 12px;color:#fff;background:var(--c);display:flex;flex-direction:column;gap:10px;min-height:68px}
  .tile:last-child:nth-child(odd){grid-column:span 2}
  .tile.cur{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--c)}
  .n{font-size:22px;font-weight:700;letter-spacing:-.02em}
  .t{font-size:13px;font-weight:600}
  h2{font-size:12px;font-weight:600;color:var(--muted);margin:12px 4px 0;text-transform:uppercase;letter-spacing:.04em}
  ul{list-style:none;margin:0;padding:0;display:grid;gap:2px}
  .row{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border-radius:9px}
  .row.cur{background:#fff;box-shadow:0 0 0 1px var(--line);font-weight:600}
  .dot{width:12px;height:12px;border-radius:50%;background:var(--c);flex:none}
  .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .cnt{color:var(--muted)}
  .add{padding:8px 10px;color:var(--accent);font-weight:600}
  form{display:grid;gap:8px;padding:8px;background:#fff;border-radius:12px;border:1px solid var(--line)}
  .sw{display:flex;gap:6px;flex-wrap:wrap}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.sel{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--c)}
  .acts{display:flex;gap:6px}
  .foot{margin-top:auto;padding-top:12px;border-top:1px solid var(--line);display:grid;gap:6px;font-size:13px}
  .who{display:flex;justify-content:space-between;gap:8px}
  .sync{color:var(--muted);display:inline-flex;align-items:center;gap:6px}
  .sync i{width:8px;height:8px;border-radius:50%;background:var(--green)}
  .sync.err i{background:var(--red)}
  .links{display:flex;gap:12px;color:var(--accent)}
  .links a{color:inherit;text-decoration:none}
  @media (max-width:760px){.side{max-height:45vh}}
</style>
