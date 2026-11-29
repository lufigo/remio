<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../../lib/api";
  import { t } from "../../lib/i18n.svelte";
  import { rel, ta, type AdminUser } from "../../lib/admin";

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
</script>

<div class="head"><div><h1>{ta("users")}</h1><p class="muted">{ta("usersHint")}</p></div>
  <span class="btn soon" title={t("soon")}>{t("localAccount")} <span class="tag">{t("soon")}</span></span></div>
{#if error}<p class="msg" role="alert">{error}</p>{/if}
{#if rows}
  <table>
    <thead><tr>{#each ["user", "role", "lists", "devs", "activity", "status"] as k (k)}<th>{ta(k)}</th>{/each}<th></th></tr></thead>
    <tbody>
      {#each rows as u (u.id)}
        <tr>
          <td><span class="who"><span class="av" style:--c={u.status === "active" ? "var(--accent)" : "#6e6e73"}>{u.display_name.trim().charAt(0).toUpperCase()}</span><b>{u.display_name}</b></span></td><td><span class="tag" class:acc={u.role === "admin"}>{u.role === "admin" ? ta("admin") : ta("userRole")}</span></td><td>{u.lists}</td><td>{u.devices}</td><td>{rel(u.last_seen_at)}</td>
          <td><span class="tag {u.status === 'active' ? 'ok' : 'bad'}">{ta(u.status)}</span></td>
          <td><div class="actions">
            <button class="btn" onclick={() => change(u, { role: u.role === "admin" ? "user" : "admin" }, ta("confirmRole", u.display_name))}>{u.role === "admin" ? ta("demote") : ta("promote")}</button>
            <button class="btn" class:danger={u.status === "active"} onclick={() => change(u, { status: u.status === "active" ? "blocked" : "active" }, ta("confirmBlock", u.display_name))}>{u.status === "active" ? ta("block") : ta("unblock")}</button>
          </div></td>
        </tr>
      {/each}
    </tbody>
  </table>
  <p class="note">{t("usersNote")}</p>
{:else if !error}<p class="muted" role="status">{ta("loading")}</p>{/if}
