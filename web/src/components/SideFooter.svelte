<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";

  const sync = $derived(store.syncState === "syncing" ? t("syncing") : store.syncState === "error" ? t("syncErr") : t("syncOk"));
  const initial = $derived((store.me?.display_name ?? "?").trim().charAt(0).toUpperCase());
</script>

<div class="sync" class:err={store.syncState === "error"}><i class="led"></i>{sync}<button title={t("syncNow")} onclick={() => void store.sync()}>{t("syncShort")}</button></div>
<div class="user">
  <span class="av" style:--c="var(--accent)">{initial}</span><span class="me">{store.me?.display_name}</span>
  {#if store.me?.role === "admin"}<a class="btn sm" href="#/admin/overview">{t("admin")}</a>{/if}
</div>
<div class="links">
  <button onclick={() => (store.settingsOpen = true)}>{t("settings")}</button>
  <button onclick={() => store.logout()}>{t("logout")}</button>
</div>

<style>
  .sync{display:flex;align-items:center;gap:0.5rem;margin-top:auto;padding:1.125rem 0.375rem 0;font-size:0.75rem;color:var(--muted)}
  .led{width:7px;height:7px;border-radius:50%;background:var(--green)}
  .sync.err .led{background:var(--red)}
  .sync button{margin-left:auto;white-space:nowrap;color:var(--accent);font-weight:600;font-size:0.75rem;padding:0.1875rem 0.375rem;border-radius:6px}
  .user{display:flex;align-items:center;gap:0.625rem;margin:0.875rem 0.25rem 0;padding-top:0.875rem;border-top:1px solid var(--line);font-size:0.8125rem}
  .me{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .user a{text-decoration:none;color:var(--ink)}
  .links{display:flex;gap:0.75rem;margin:0.5rem 0.25rem 0;font-size:0.75rem;color:var(--muted)}
</style>
