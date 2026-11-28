<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../../lib/api";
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

<h1>{ta("users")}</h1>
<p class="muted">{ta("usersHint")}</p>
{#if error}<p class="msg" role="alert">{error}</p>{/if}
{#if rows}
  <table>
    <thead><tr>{#each ["user", "role", "lists", "devs", "activity", "status"] as k (k)}<th>{ta(k)}</th>{/each}<th></th></tr></thead>
    <tbody>
      {#each rows as u (u.id)}
        <tr>
          <td>{u.display_name}</td><td>{u.role === "admin" ? ta("admin") : ta("userRole")}</td><td>{u.lists}</td><td>{u.devices}</td><td>{rel(u.last_seen_at)}</td>
          <td><span class="pill {u.status === 'active' ? 'ok' : 'down'}">{ta(u.status)}</span></td>
          <td><div class="actions">
            <button class="btn" onclick={() => change(u, { role: u.role === "admin" ? "user" : "admin" }, ta("confirmRole", u.display_name))}>{u.role === "admin" ? ta("demote") : ta("promote")}</button>
            <button class="btn" class:danger={u.status === "active"} onclick={() => change(u, { status: u.status === "active" ? "blocked" : "active" }, ta("confirmBlock", u.display_name))}>{u.status === "active" ? ta("block") : ta("unblock")}</button>
          </div></td>
        </tr>
      {/each}
    </tbody>
  </table>
{:else if !error}<p class="muted" role="status">{ta("loading")}</p>{/if}
