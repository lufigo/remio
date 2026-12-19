<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../../lib/api";
  import { t } from "../../lib/i18n.svelte";
  import { errText, rel, ta, type AdminUser } from "../../lib/admin";
  import Icon from "../Icon.svelte";

  let rows = $state<AdminUser[] | null>(null);
  let error = $state("");
  const load = () => api<AdminUser[]>("/admin/users").then((r) => (rows = r)).catch(() => (error = ta("error")));
  onMount(() => void load());

  async function change(u: AdminUser, body: object, confirmText: string) {
    if (!confirm(confirmText)) return;
    error = "";
    try { await api(`/admin/users/${u.id}`, { method: "PATCH", body }); await load(); }
    catch (e) { error = e instanceof ApiError && e.code === "last_admin" ? ta("last_admin") : ta("error"); }
  }

  // without SMTP the admin hands the user a one-time link to set a new password
  let reset = $state<{ who: string; url: string } | null>(null);
  let copied = $state(false);
  async function resetLink(u: AdminUser) {
    error = "";
    copied = false;
    try { reset = { who: u.display_name, url: (await api<{ url: string }>(`/admin/users/${u.id}/reset-link`, { method: "POST" })).url }; }
    catch (e) { error = errText(e instanceof ApiError ? e.code : ""); }
  }
</script>

<div class="head"><div><h1>{ta("users")}</h1><p class="muted">{ta("usersHintLocal")}</p></div>
  <a class="btn primary inv" href="#/admin/auth"><Icon name="invite" size={16} /> {ta("invite")}</a></div>
{#if reset}
  <div class="made" role="status">
    <b>{ta("resetFor", reset.who)}</b>
    <div class="url"><code>{reset.url}</code><button class="btn" onclick={() => void navigator.clipboard.writeText(reset!.url).then(() => (copied = true))}><Icon name="copy" size={16} /> {copied ? ta("copied") : ta("copy")}</button></div>
    <small>{ta("resetOnce")}</small>
  </div>
{/if}
{#if error}<p class="msg" role="alert">{error}</p>{/if}
{#if rows}
  <table>
    <thead><tr>{#each ["user", "email", "method", "role", "lists", "devs", "activity", "status"] as k (k)}<th>{ta(k)}</th>{/each}<th></th></tr></thead>
    <tbody>
      {#each rows as u (u.id)}
        <tr>
          <td><span class="who"><span class="av" style:--c={u.status === "active" ? "var(--accent)" : "#6e6e73"}>{u.display_name.trim().charAt(0).toUpperCase()}</span><b>{u.display_name}</b></span></td><td>{u.email ?? ta("none")}</td>
          <td>{#if u.has_password}<span class="tag">{ta("m_password")}</span>{/if} {#if u.oidc}<span class="tag">{ta("m_oidc")}</span>{/if}</td><td><span class="tag" class:acc={u.role === "admin"}>{u.role === "admin" ? ta("admin") : ta("userRole")}</span></td><td>{u.lists}</td><td>{u.devices}</td><td>{rel(u.last_seen_at)}</td>
          <td><span class="tag {u.status === 'active' ? 'ok' : 'bad'}">{ta(u.status)}</span></td>
          <td><div class="actions">
            <!-- local accounts, also one made without a password yet; an OIDC-only account sets its first password itself after a fresh OIDC sign-in -->
            {#if u.email && (u.has_password || !u.oidc)}<button class="btn" onclick={() => void resetLink(u)}><Icon name="key" size={14} /> {ta("resetLink")}</button>{/if}
            <button class="btn" onclick={() => change(u, { role: u.role === "admin" ? "user" : "admin" }, ta("confirmRole", u.display_name))}>{u.role === "admin" ? ta("demote") : ta("promote")}</button>
            <button class="btn" class:danger={u.status === "active"} onclick={() => change(u, { status: u.status === "active" ? "blocked" : "active" }, ta("confirmBlock", u.display_name))}>{u.status === "active" ? ta("block") : ta("unblock")}</button>
          </div></td>
        </tr>
      {/each}
    </tbody>
  </table>
  <p class="note">{t("usersNote")}</p>
{:else if !error}<p class="muted" role="status">{ta("loading")}</p>{/if}

<style>
  .inv{display:inline-flex;align-items:center;gap:0.375rem;text-decoration:none}
  .made{display:grid;gap:0.5rem;padding:0.875rem;border-radius:12px;background:var(--fill);font-size:0.875rem;max-width:44rem}
  .url{display:flex;gap:0.5rem;align-items:center}
  .url code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.8125rem}
  .url .btn{display:inline-flex;align-items:center;gap:0.375rem;flex:none}
  .made small{color:var(--muted)}
  td .btn :global(.i){vertical-align:-2px}
</style>
