<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../lib/api";
  import { day, ta } from "../../lib/admin";

  type Row = { id: string; title: string; kind: "folder" | "note"; collection: string; created_by: string; created_at: string; expires_at: string | null; has_password: boolean };
  let enabled = $state(true);
  let rows = $state<Row[] | null>(null);
  let error = $state("");
  const load = () => api<{ enabled: boolean; links: Row[] }>("/admin/note-links").then((r) => { enabled = r.enabled; rows = r.links; error = ""; }).catch(() => (error = ta("error")));
  onMount(() => void load());

  async function flip() {
    try { await api("/admin/note-links/enabled", { method: "PUT", body: { enabled: !enabled } }); await load(); } catch { error = ta("error"); }
  }
  async function revoke(l: Row) {
    if (!confirm(ta("confirmRevoke", l.title || "—"))) return;
    try { await api(`/admin/note-links/${l.id}`, { method: "DELETE" }); await load(); } catch { error = ta("error"); }
  }
</script>

<h1>{ta("links")}</h1>
<p class="muted">{ta("linksHint")}</p>
{#if error}<p class="msg" role="alert">{error}</p>{/if}
{#if rows}
  <div class="card sw">
    <label><input type="checkbox" checked={enabled} onchange={() => void flip()} /> <b>{ta("linksEnabled")}</b></label>
    {#if !enabled}<p class="muted">{ta("linksOff")}</p>{/if}
  </div>
  {#if rows.length}
    <table>
      <thead><tr><th>{ta("target")}</th><th>{ta("author")}</th><th>{ta("created")}</th><th>{ta("expires")}</th><th>{ta("password")}</th><th></th></tr></thead>
      <tbody>
        {#each rows as l (l.id)}
          <tr>
            <td><b>{l.title || "—"}</b><br><span class="muted2">{l.collection}</span></td><td>{l.created_by}</td><td>{day(l.created_at)}</td>
            <td>{l.expires_at ? day(l.expires_at) : ta("none")}</td><td>{l.has_password ? ta("yes") : ta("no")}</td>
            <td><button class="btn danger" onclick={() => void revoke(l)}>{ta("revoke")}</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}<p class="muted">{ta("noLinks")}</p>{/if}
{:else if !error}<p class="muted" role="status">{ta("loading")}</p>{/if}

<style>
  .muted2{color:var(--muted);font-size:0.75rem}
  .sw label{display:flex;align-items:center;gap:0.5rem}
</style>
