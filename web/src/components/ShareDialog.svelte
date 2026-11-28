<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";

  const list = $derived(store.lists.find((l) => l.id === store.shareListId));
  const owner = $derived(list ? store.isOwner(list.id) : false);
  const members = $derived(list ? store.membersOf(list.id) : []);
  let q = $state("");
  let found = $state<{ id: string; display_name: string }[] | null>(null);

  // debounced search, results older than the latest query are dropped
  $effect(() => {
    const v = q.trim();
    if (v.length < 2) { found = null; return; }
    const h = setTimeout(async () => {
      try {
        const r = await store.searchUsers(v);
        if (v === q.trim()) found = r.filter((u) => !members.some((m) => m.user_id === u.id));
      } catch { found = []; }
    }, 250);
    return () => clearTimeout(h);
  });

  async function add(id: string) { if (list) { await store.addMember(list.id, id); q = ""; } }
  function leave() { if (list && confirm(t("confirmLeave", list.name))) void store.removeMember(list.id, store.me!.id); }
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") store.shareListId = null; }} />
{#if list}
  <div class="back" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) store.shareListId = null; }}>
    <div class="dlg" role="dialog" aria-modal="true" aria-label={`${t("share")}: ${list.name}`}>
      <h2>{t("share")}: {list.name}</h2>
      <ul>
        {#each members as m (m.user_id)}
          <li>
            <span class="n">{m.display_name}{#if m.user_id === store.me?.id} <span class="role">({t("you")})</span>{/if}</span>
            {#if m.role === "owner"}<span class="role">{t("owner")}</span>
            {:else if owner}<button class="btn" onclick={() => void store.removeMember(list.id, m.user_id)}>{t("remove")}</button>{/if}
          </li>
        {/each}
        {#if members.length === 0}<li class="role">{store.me?.display_name}</li>{/if}
      </ul>

      {#if owner}
        <input type="search" bind:value={q} placeholder={t("findUsers")} aria-label={t("findUsers")} maxlength="100" />
        {#if found}
          <ul class="res">
            {#each found as u (u.id)}
              <li><span class="n">{u.display_name}</span><button class="btn primary" onclick={() => void add(u.id)}>{t("add")}</button></li>
            {:else}<li class="role">{t("noUsers")}</li>{/each}
          </ul>
        {/if}
      {:else}
        <button class="btn danger" onclick={leave}>{t("leave")}</button>
      {/if}
      <button class="btn close" onclick={() => (store.shareListId = null)}>{t("close")}</button>
    </div>
  </div>
{/if}

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:20}
  .dlg{background:var(--bg);border-radius:16px;padding:22px;width:min(440px,92vw);display:grid;gap:12px;max-height:90vh;overflow:auto}
  h2{font-size:18px;overflow-wrap:anywhere}
  ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
  li{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)}
  .n{overflow-wrap:anywhere}
  .role{color:var(--muted);font-size:13px}
  .close{justify-self:start}
</style>
