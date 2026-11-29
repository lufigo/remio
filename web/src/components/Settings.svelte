<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { store, type Theme } from "../lib/store.svelte";
  import { exit } from "../lib/motion";

  const prefs = $derived(store.me!.prefs);
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") store.settingsOpen = false; }} />
<div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) store.settingsOpen = false; }}>
  <div class="dlg" out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-label={t("settings")}>
    <h2>{t("settings")}</h2>
    <label>{t("language")}
      <select value={prefs.locale} onchange={(e) => void store.savePrefs({ locale: e.currentTarget.value as "cs" | "en" })}>
        <option value="cs">Čeština</option><option value="en">English</option>
      </select>
    </label>
    <label>{t("theme")}
      <select value={store.theme} onchange={(e) => store.setTheme(e.currentTarget.value as Theme)}>
        {#each ["auto", "light", "dark"] as v (v)}<option value={v}>{t(`theme_${v}` as never)}</option>{/each}
      </select>
    </label>
    <label>{t("allDay")}
      <input type="time" value={prefs.all_day_time} required onchange={(e) => { if (e.currentTarget.value) void store.savePrefs({ all_day_time: e.currentTarget.value }); }} />
    </label>
    <label class="check"><input type="checkbox" checked={prefs.notify_assigned} onchange={(e) => void store.savePrefs({ notify_assigned: e.currentTarget.checked })} /> {t("notifyAssigned")}</label>
    <div class="grp">{t("data")}
      <div class="row"><span>{t("account")}: {store.me?.display_name} · {location.host}</span></div>
      <div class="row">
        <button class="btn" onclick={() => void store.sync()}>{t("syncNow")}</button>
        <button class="btn" onclick={() => void store.exportData()}>{t("exportMine")}</button>
        <button class="btn" onclick={() => { store.settingsOpen = false; store.go({ kind: "trash" }); }}>{t("trash")}{store.trash.length ? ` (${store.trash.length})` : ""}</button>
      </div>
      <small>{t("exportHint")}</small>
    </div>
    <button class="btn primary" onclick={() => (store.settingsOpen = false)}>{t("close")}</button>
  </div>
</div>

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:20}
  .dlg{background:var(--bg);border-radius:16px;padding:1.375rem;width:min(420px,92vw);display:grid;gap:0.875rem}
  h2{font-size:1.125rem}
  label{display:grid;gap:0.25rem;font-size:0.8125rem;color:var(--muted);font-weight:600}
  label select,label input{font-weight:400;color:var(--ink);font-size:0.9375rem}
  .check{display:flex;align-items:center;gap:0.5rem}
  .check input{padding:0}
  .btn{justify-self:start}
  .grp{display:grid;gap:0.5rem;font-size:0.8125rem;color:var(--muted);font-weight:600}
  .row{display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;font-weight:400}
  small{font-weight:400}
</style>
