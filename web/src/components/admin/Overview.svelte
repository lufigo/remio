<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../lib/api";
  import Notifications from "./Notifications.svelte";
  import { bytes, day, rel, ta, type Stats } from "../../lib/admin";

  let s = $state<Stats | null>(null);
  let failed = $state(false);
  onMount(() => { api<Stats>("/admin/stats").then((r) => (s = r)).catch(() => (failed = true)); });
  const used = $derived(s?.disk_total_bytes && s.attachments_bytes != null ? Math.min(100, (s.attachments_bytes / s.disk_total_bytes) * 100) : null);
</script>

<h1>{ta("overview")}</h1>
<p class="muted">{ta("instance")}</p>
{#if failed}<p class="msg" role="alert">{ta("error")}</p>
{:else if !s}<p class="muted" role="status">{ta("loading")}</p>
{:else}
  <div class="grid">
    <div class="card"><span class="l">{ta("usersN")}</span><span class="n">{s.users}</span><span class="l">{ta("activeBlocked", String(s.users_active), String(s.users_blocked))}</span></div>
    <div class="card"><span class="l">{ta("tasks")}</span><span class="n">{s.tasks}</span><span class="l">{ta("doneN", String(s.done_tasks))}</span></div>
    <div class="card"><span class="l">{ta("attachments")}</span><span class="n">{bytes(s.attachments_bytes)}</span><span class="l">{ta("ofDisk", bytes(s.attachments_bytes), bytes(s.disk_total_bytes))}</span>
      {#if used != null}<div class="bar"><i style:width="{used}%"></i></div>{/if}</div>
    <div class="card"><span class="l">{ta("lastSync")}</span><span class="n">{s.last_sync ? rel(s.last_sync.at) : ta("none")}</span><span class="l">{s.last_sync ? `${s.last_sync.device} · ${s.last_sync.user}` : ""}</span></div>
  </div>
  <Notifications initial={s.push} />
  <div class="grid2">
  <div class="card"><h3>{ta("services")}</h3>
    {#each Object.entries(s.services) as [k, v] (k)}<div class="svc"><span>{ta(`svc_${k}`)}</span><span class="pill {v}">{ta(v)}</span></div>{/each}
  </div>
  <div class="card"><h3>{ta("maintenance")}</h3>
    <div class="svc"><span>{ta("purgeDue")}</span><span>{s.pending_purge}</span></div>
    <div class="svc"><span>{ta("purgeNext")}</span><span>{day(s.next_purge_at)}</span></div>
    <div class="svc"><span>{ta("lastCleanup")}</span><span>{s.last_cleanup ? `${rel(s.last_cleanup.at)}, ${ta("cleanedRows", String(s.last_cleanup.rows))}` : ta("never")}</span></div>
    <div class="svc"><span>{ta("lastBackup")}</span><span>{rel(s.last_backup_at)}</span></div>
    <div class="svc"><span>{ta("version")}</span><span>{s.version}</span></div>
  </div>
  </div>
{/if}
