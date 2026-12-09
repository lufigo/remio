<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  const target = $derived(notes.shareTarget);
  const coll = $derived(target?.kind === "collection" ? notes.collections.find((c) => c.id === target.id) : undefined);
  const note = $derived(target && target.kind !== "collection" ? notes.node(target.id) ?? notes.shared.find((s) => s.id === target.id) : undefined);
  const title = $derived(coll?.name ?? (note as { title?: string } | undefined)?.title ?? "");
  // who may change what: the owner manages a collection, owner and editor share a note, a sharee may only drop theirs
  const myRole = $derived(coll?.role ?? (note && "collection_id" in note ? notes.collectionOf(note)?.role : undefined) ?? "viewer");
  const manage = $derived(target?.kind === "collection" ? myRole === "owner" : myRole === "owner" || myRole === "editor");
  const people = $derived(notes.people);
  let q = $state("");
  let found = $state<{ id: string; display_name: string }[] | null>(null);
  let pick = $state<"editor" | "viewer">("editor");
  const isNode = $derived(target?.kind !== "collection");
  const showMembers = $derived(target?.kind !== "folder");
  let lpw = $state(""), lexp = $state("");
  const when = (s: string) => new Date(s).toLocaleDateString();
  async function makeLink() { await notes.createLink(lpw, lexp); lpw = ""; lexp = ""; }
  async function copy() { if (notes.freshLink) { await navigator.clipboard?.writeText(notes.freshLink).catch(() => {}); store.flash(t("linkCopied")); } }

  $effect(() => {
    const v = q.trim();
    if (v.length < 2) { found = null; return; }
    const h = setTimeout(async () => {
      try {
        const r = await store.searchUsers(v);
        if (v === q.trim()) found = r.filter((u) => !people.some((m) => m.user_id === u.id));
      } catch { found = []; }
    }, 250);
    return () => clearTimeout(h);
  });
  const roleName = (r: string) => (r === "owner" ? t("owner") : r === "editor" ? t("roleEditor") : t("roleViewer"));
  async function add(id: string) { await notes.setPerson(id, pick); q = ""; }
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && notes.shareTarget && !store.menu) notes.closeShare(); }} />
{#if target}
  <aside class="detail" aria-label={`${t("share")}: ${title}`}>
    <div class="top"><span class="muted">{title || t("untitled")}</span><button class="btn sm" onclick={() => notes.closeShare()}>{t("close")}</button></div>
    <div class="d-title"><div class="t1">{target.kind === "collection" ? t("shareCollection") : target.kind === "folder" ? t("shareFolder") : t("shareNote")}</div><div class="t2">{target.kind === "collection" ? t("shareCollectionDesc") : target.kind === "folder" ? t("shareFolderDesc") : t("shareNoteDesc")}</div></div>

    {#if showMembers}
    <div class="gl">{t("members")}</div>
    <div class="grp">
      {#each people as m (m.user_id)}
        <div class="fld">
          <span class="av" style:--c={m.role === "owner" ? "var(--accent)" : "#c2305f"}>{m.display_name.trim().charAt(0).toUpperCase()}</span>
          <span class="l">{m.display_name}{#if m.user_id === store.me?.id} ({t("you")}){/if}{#if !manage || m.role === "owner"}<span class="s2">{roleName(m.role)}</span>{/if}</span>
          {#if manage && m.role !== "owner"}
            <select class="v" value={m.role} aria-label={t("role")} onchange={(e) => void notes.setPerson(m.user_id, e.currentTarget.value as "editor" | "viewer")}>
              <option value="editor">{t("roleEditor")}</option><option value="viewer">{t("roleViewer")}</option>
            </select>
            <button class="x" aria-label={t("remove")} onclick={() => void notes.removePerson(m.user_id)}><Icon name="close" size={16} /></button>
          {/if}
        </div>
      {/each}
      {#if people.length === 0}<div class="fld muted">{t("noOthers")}</div>{/if}
    </div>

    {#if manage}
      <div class="gl">{t("invite")}</div>
      <div class="grp">
        <label class="fld"><Icon name="search" size={18} />
          <input class="plain" type="search" bind:value={q} placeholder={t("findUsers")} aria-label={t("findUsers")} maxlength="100" /></label>
        <div class="fld"><span class="l">{t("role")}</span>
          <select class="v" bind:value={pick} aria-label={t("role")}><option value="editor">{t("roleEditor")}</option><option value="viewer">{t("roleViewer")}</option></select></div>
        {#if found}
          {#each found as u (u.id)}
            <div class="fld"><span class="av" style:--c="#3f7d45">{u.display_name.trim().charAt(0).toUpperCase()}</span><span class="l">{u.display_name}</span>
              <button class="btn sm primary v" onclick={() => void add(u.id)}>{t("invite")}</button></div>
          {:else}<div class="fld muted">{t("noUsers")}</div>{/each}
        {/if}
      </div>
      <p class="note">{t("inviteNote")}</p>
    {:else if people.some((m) => m.user_id === store.me?.id) || target.kind === "note"}
      <button class="btn danger leave" onclick={() => void notes.leave(target)}>{target.kind === "collection" ? t("leaveCollection") : t("leaveNote")}</button>
    {/if}
    {/if}

    {#if isNode && manage}
      <div class="gl">{t("publicLink")}</div>
      <div class="grp">
        {#each notes.links as l (l.id)}
          <div class="fld"><Icon name="link" size={18} />
            <span class="l">{t("linkMade", when(l.created_at))}<span class="s2">{l.has_password ? t("linkPw") : t("linkNoPw")} · {l.expires_at ? t("linkUntil", when(l.expires_at)) : t("linkForever")}</span></span>
            <button class="btn sm danger v" onclick={() => void notes.revokeLink(l.id)}>{t("linkRevoke")}</button></div>
        {/each}
        {#if notes.freshLink}
          <div class="fld fresh"><input class="plain" readonly value={notes.freshLink} aria-label={t("publicLink")} onfocus={(e) => e.currentTarget.select()} />
            <button class="btn sm primary" onclick={() => void copy()}><Icon name="copy" size={14} /> {t("copy")}</button></div>
          <div class="fld muted small">{t("linkOnce")}</div>
        {/if}
        <label class="fld"><Icon name="lock" size={18} /><input class="plain" type="password" bind:value={lpw} placeholder={t("linkPwHint")} aria-label={t("linkPwHint")} autocomplete="off" maxlength="200" /></label>
        <label class="fld"><span class="l">{t("linkExpiry")}</span><input class="v" type="date" bind:value={lexp} min={new Date().toISOString().slice(0, 10)} aria-label={t("linkExpiry")} /></label>
        <div class="fld"><button class="btn primary" disabled={lpw.length > 0 && lpw.length < 8} onclick={() => void makeLink()}>{t("linkCreate")}</button></div>
      </div>
      <p class="note">{t("linkNote")}</p>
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
  .l{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
  .s2{font-size:0.75rem;color:var(--muted)}
  .v{margin-left:auto}
  select.v{padding:0.25rem 0.5rem;font-size:0.8125rem}
  .x{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;color:var(--muted)}
  .plain{border:0;background:none;padding:0;flex:1}
  .fresh .plain{font-size:0.8125rem;overflow:hidden;text-overflow:ellipsis}
  .small{font-size:0.75rem;min-height:0;padding-top:0.25rem}
  .note{font-size:0.75rem;color:var(--muted);margin:0.375rem 0.625rem 0;line-height:1.4}
  .leave{align-self:flex-start;margin-top:1.25rem}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
</style>
