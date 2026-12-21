<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { CAL_MODES, store, type CalMode, type Theme } from "../lib/store.svelte";
  import { exit } from "../lib/motion";

  import PropsSettings from "./settings/PropsSettings.svelte";
  import AccountSettings from "./settings/AccountSettings.svelte";
  import AppPasswords from "./settings/AppPasswords.svelte";
  import Icon from "./Icon.svelte";

  const prefs = $derived(store.me!.prefs);
  type Section = "general" | "account" | "tasks" | "notes" | "calendar" | "apps";
  let section = $state<Section>("general");
  const SECTIONS: { id: Section; label: "setGeneral" | "account" | "setTasks" | "setNotes" | "modCalendar" | "ap_tab"; icon: "settings" | "person" | "check" | "file" | "cal" | "calsched" }[] = [
    { id: "general", label: "setGeneral", icon: "settings" }, { id: "account", label: "account", icon: "person" }, { id: "tasks", label: "setTasks", icon: "check" }, { id: "notes", label: "setNotes", icon: "file" },
    { id: "calendar", label: "modCalendar", icon: "cal" }, { id: "apps", label: "ap_tab", icon: "calsched" },
  ];
  const VIEW = { day: "calDay", week: "calWeek", month: "calMonth", year: "calYear", agenda: "calAgenda" } as const;
  const writable = $derived(store.calendars.filter((c) => store.canEdit(c.id)));
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") store.settingsOpen = false; }} />
<div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) store.settingsOpen = false; }}>
  <div class="dlg" out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-label={t("settings")}>
    <nav class="nav" aria-label={t("settingsNav")}>
      <h2>{t("settings")}</h2>
      {#each SECTIONS as x (x.id)}
        <button class:on={section === x.id} aria-current={section === x.id ? "page" : undefined} onclick={() => (section = x.id)}><Icon name={x.icon} size={16} /> {t(x.label)}</button>
      {/each}
    </nav>
    <div class="pane">
      {#if section === "general"}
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
        <div class="grp">{t("data")}
          <div class="row"><span>{t("account")}: {store.me?.display_name} · {location.host}</span></div>
          <div class="row">
            <button class="btn" onclick={() => void store.sync()}>{t("syncNow")}</button>
            <button class="btn" onclick={() => void store.exportData()}>{t("exportMine")}</button>
            <button class="btn" onclick={() => { store.settingsOpen = false; store.go({ kind: "trash" }); }}>{t("trash")}{store.trash.length ? ` (${store.trash.length})` : ""}</button>
          </div>
          <small>{t("exportHint")}</small>
        </div>
      {:else if section === "account"}
        <AccountSettings />
      {:else if section === "tasks"}
        <label>{t("allDay")}
          <input type="time" value={prefs.all_day_time} required onchange={(e) => { if (e.currentTarget.value) void store.savePrefs({ all_day_time: e.currentTarget.value }); }} />
        </label>
        <label class="check"><input type="checkbox" checked={prefs.notify_assigned} onchange={(e) => void store.savePrefs({ notify_assigned: e.currentTarget.checked })} /> {t("notifyAssigned")}</label>
      {:else if section === "calendar"}
        <label>{t("setCalView")}
          <select value={prefs.calendar_view ?? "week"} onchange={(e) => void store.savePrefs({ calendar_view: e.currentTarget.value as CalMode })}>
            {#each CAL_MODES as m (m)}<option value={m}>{t(VIEW[m])}</option>{/each}
          </select>
        </label>
        <label>{t("setCalDefault")}
          <select value={writable.some((c) => c.id === prefs.default_calendar_id) ? prefs.default_calendar_id : ""} onchange={(e) => void store.savePrefs({ default_calendar_id: e.currentTarget.value || null })}>
            <option value="">{t("setCalFirst")}</option>
            {#each writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select>
          <small>{t("setCalDefaultHint")}</small>
        </label>
      {:else if section === "apps"}
        <AppPasswords />
      {:else}
        <PropsSettings />
      {/if}
      <button class="btn primary close" onclick={() => (store.settingsOpen = false)}>{t("close")}</button>
    </div>
  </div>
</div>

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:20}
  .dlg{background:var(--bg);border-radius:16px;width:min(56rem,94vw);height:min(40rem,88vh);display:grid;grid-template-columns:13rem 1fr;overflow:hidden}
  .nav{background:var(--side);padding:1.25rem 0.75rem;display:flex;flex-direction:column;gap:0.25rem;border-right:1px solid var(--line)}
  .nav button{display:flex;align-items:center;gap:0.5rem;text-align:left;padding:0.5rem 0.625rem;border-radius:0.5rem;color:var(--ink);font-size:0.9375rem}
  .nav button:hover{background:var(--fill)}
  .nav button.on{background:var(--sel);font-weight:600}
  .pane{padding:1.375rem 1.5rem;display:flex;flex-direction:column;gap:0.875rem;overflow:auto;min-width:0}
  .close{margin-top:auto;align-self:flex-start}
  h2{font-size:1.125rem;padding:0 0.625rem 0.5rem;margin:0}
  @media (max-width:40rem){.dlg{grid-template-columns:1fr;grid-template-rows:auto 1fr;height:92vh}.nav{flex-direction:row;flex-wrap:wrap;border-right:0;border-bottom:1px solid var(--line);padding:0.75rem}.nav h2{width:100%;padding:0}}
  label{display:grid;gap:0.25rem;font-size:0.8125rem;color:var(--muted);font-weight:600}
  label select,label input{font-weight:400;color:var(--ink);font-size:0.9375rem}
  .check{display:flex;align-items:center;gap:0.5rem}
  .check input{padding:0}
  .btn{justify-self:start}
  .grp{display:grid;gap:0.5rem;font-size:0.8125rem;color:var(--muted);font-weight:600}
  .row{display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;font-weight:400}
  small{font-weight:400}
</style>
