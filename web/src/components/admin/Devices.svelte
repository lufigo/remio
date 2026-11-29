<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../lib/api";
  import { rel, ta, type AdminDevice } from "../../lib/admin";

  let rows = $state<AdminDevice[] | null>(null);
  let error = $state("");
  const load = () => api<AdminDevice[]>("/admin/devices").then((r) => (rows = r)).catch(() => (error = ta("error")));
  onMount(() => void load());

  async function out(d: AdminDevice) {
    if (!confirm(ta("confirmLogout", `${d.name} (${d.user_display_name})`))) return;
    try { await api(`/admin/devices/${d.id}`, { method: "DELETE" }); await load(); } catch { error = ta("error"); }
  }
</script>

<h1>{ta("devices")}</h1>
<p class="muted">{ta("devicesHint")}</p>
{#if error}<p class="msg" role="alert">{error}</p>{/if}
{#if rows}
  <table>
    <thead><tr><th>{ta("device")}</th><th>{ta("user")}</th><th>{ta("push")}</th><th>{ta("appVersion")}</th><th>{ta("lastSync")}</th><th></th></tr></thead>
    <tbody>
      {#each rows as d (d.id)}
        <tr>
          <td><b>{d.name}</b><br><span class="muted2">{d.platform}</span></td><td>{d.user_display_name}</td><td><span class="tag" class:ok={d.push_provider !== "none"}>{d.push_provider === "none" ? ta("noPush") : d.push_provider.toUpperCase()}</span></td>
          <td>{d.app_version ?? ta("none")}</td><td>{rel(d.last_sync_at)}</td>
          <td><button class="btn danger" onclick={() => out(d)}>{ta("logout")}</button></td>
        </tr>
      {/each}
    </tbody>
  </table>
{:else if !error}<p class="muted" role="status">{ta("loading")}</p>{/if}

<style>
  .muted2{color:var(--muted);font-size:0.75rem}
</style>
