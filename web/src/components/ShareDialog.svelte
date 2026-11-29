<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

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
  <aside class="detail" aria-label={`${t("share")}: ${list.name}`}>
    <div class="top"><span class="muted">{list.name}</span><button class="btn sm" onclick={() => (store.shareListId = null)}>{t("close")}</button></div>
    <div class="d-title"><div class="t1">{t("shareTitle")}</div><div class="t2">{t("shareDesc")}</div></div>

    <div class="gl">{t("members")}</div>
    <div class="grp">
      {#each members as m (m.user_id)}
        <div class="fld">
          <span class="av" style:--c={m.role === "owner" ? "var(--accent)" : "#c2305f"}>{m.display_name.trim().charAt(0).toUpperCase()}</span>
          <span class="l">{m.display_name}{#if m.user_id === store.me?.id} ({t("you")}){/if}<span class="s2">{m.role === "owner" ? t("owner") : t("memberRole")}</span></span>
          {#if m.role !== "owner" && owner}<button class="btn sm danger v" onclick={() => void store.removeMember(list.id, m.user_id)}>{t("remove")}</button>{/if}
        </div>
      {/each}
      {#if members.length === 0}<div class="fld"><span class="av" style:--c="var(--accent)">{(store.me?.display_name ?? "?").trim().charAt(0).toUpperCase()}</span><span class="l">{store.me?.display_name} ({t("you")})<span class="s2">{t("owner")}</span></span></div>{/if}
    </div>

    {#if owner}
      <div class="gl">{t("invite")}</div>
      <div class="grp">
        <label class="fld"><Icon name="search" size={18} />
          <input class="plain" type="search" bind:value={q} placeholder={t("findUsers")} aria-label={t("findUsers")} maxlength="100" /></label>
        {#if found}
          {#each found as u (u.id)}
            <div class="fld"><span class="av" style:--c="#3f7d45">{u.display_name.trim().charAt(0).toUpperCase()}</span><span class="l">{u.display_name}</span>
              <button class="btn sm primary v" onclick={() => void add(u.id)}>{t("invite")}</button></div>
          {:else}<div class="fld muted">{t("noUsers")}</div>{/each}
        {/if}
      </div>
      <p class="note">{t("inviteNote")}</p>
    {:else}
      <button class="btn danger leave" onclick={leave}>{t("leave")}</button>
    {/if}
  </aside>
{/if}

<style>
  .detail{border-left:1px solid var(--line);background:var(--side);padding:1rem 1rem 1.75rem;display:flex;flex-direction:column;overflow:auto;min-height:0}
  .detail > :global(*){flex:none}
  .top{display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.75rem;font-size:0.8125rem}
  .muted{color:var(--muted)}
  .d-title{background:var(--bg);border-radius:18px;padding:0.875rem 1rem}
  .t1{font-size:1.3125rem;font-weight:700;letter-spacing:-.02em;padding-bottom:0.625rem;border-bottom:1px solid var(--line)}
  .t2{font-size:0.875rem;margin-top:0.625rem}
  .gl{font-size:0.75rem;font-weight:600;color:var(--muted);margin:1rem 0.5rem 0.375rem}
  .grp{background:var(--bg);border-radius:18px;overflow:hidden}
  .fld{display:flex;align-items:center;gap:0.75rem;padding:0.6875rem 1rem;min-height:50px;font-size:0.9375rem}
  .fld+.fld{border-top:1px solid var(--line)}
  .fld :global(.i){color:var(--muted)}
  .l{display:flex;flex-direction:column}
  .s2{font-size:0.75rem;color:var(--muted)}
  .v{margin-left:auto}
  .plain{border:0;background:none;padding:0;flex:1}
  .note{font-size:0.75rem;color:var(--muted);margin:0.375rem 0.625rem 0;line-height:1.4}
  .leave{align-self:flex-start;margin-top:1.25rem}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
</style>
