<script lang="ts">
  import { onMount } from "svelte";
  import { api, raw } from "../../lib/api";
  import { rel, ta, type AdminUser, type Stats } from "../../lib/admin";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  let s = $state<Stats | null>(null);
  let people = $state<AdminUser[]>([]);
  let pick = $state("");
  let note = $state(false);
  const load = async () => { [s, people] = await Promise.all([api<Stats>("/admin/stats"), api<AdminUser[]>("/admin/users")]); pick ||= people[0]?.id ?? ""; };
  onMount(() => void load().catch(() => store.flash(ta("error"))));

  // a fetch with the cookie refresh, then a blob download: a plain link would fail when the access token has just expired
  async function download(path: string, name: string) {
    try {
      const url = URL.createObjectURL(await (await raw(path, {})).blob());
      Object.assign(document.createElement("a"), { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch { store.flash(ta("error")); }
  }
  async function cleanup() {
    await api("/admin/cleanup", { method: "POST" });
    note = true;
    setTimeout(() => void load(), 2500);
  }
  const cmd = "./ops/backup.sh\n./ops/restore.sh backups/db-<stamp>.dump backups/data-<stamp>.tar --yes";
</script>

<h1>{ta("backup")}</h1>
<p class="muted">{ta("backupHint")}</p>
<div class="grid2">
<div class="card"><h3>{ta("exportAll")}</h3><p class="muted">{ta("exportAllHint")}</p>
  <p><button class="btn primary" onclick={() => download("/admin/export", "remio-export.zip")}><Icon name="download" size={16} /> {ta("download")}</button></p></div>
<div class="card"><h3>{ta("exportUser")}</h3><p class="muted">{ta("exportUserHint")}</p>
  <div class="actions">
    <select bind:value={pick} aria-label={ta("exportUser")}>{#each people as u (u.id)}<option value={u.id}>{u.display_name}</option>{/each}</select>
    <button class="btn" disabled={!pick} onclick={() => download(`/admin/export?user_id=${encodeURIComponent(pick)}`, "remio-export-user.zip")}>{ta("download")}</button>
  </div></div>
</div>
<div class="card"><h3>{ta("cleanup")}</h3><p class="muted">{ta("cleanupHint")}</p>
  {#if s}<p>{ta("purgeDue")}: {s.pending_purge}</p>{/if}
  <div class="actions"><button class="btn" onclick={cleanup}>{ta("cleanup")}</button></div>
  {#if note}<p class="muted" role="status">{ta("cleanupStarted")}</p>{/if}</div>
<div class="card"><h3>{ta("howTitle")}</h3><p class="muted">{ta("howHint")}</p>
  {#if s}<p>{ta("lastBackup")}: {rel(s.last_backup_at)}</p>{/if}<pre>{cmd}</pre></div>
