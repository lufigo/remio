<script lang="ts">
  import { api, ApiError } from "../../lib/api";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import { exit } from "../../lib/motion";
  import Icon from "../Icon.svelte";

  const me = $derived(store.me!);
  let name = $state(store.me!.display_name);
  let current = $state(""), next = $state("");
  let nameMsg = $state(""), pwMsg = $state(""), pwErr = $state(""), busy = $state(false);

  async function saveName(e: SubmitEvent) {
    e.preventDefault();
    nameMsg = "";
    if (await store.saveName(name.trim())) nameMsg = t("acc_saved");
  }

  async function savePassword(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    pwMsg = pwErr = "";
    try {
      await api("/me/password", { method: "POST", body: me.has_password ? { current_password: current, new_password: next } : { new_password: next } });
      store.me = { ...me, has_password: true };
      current = next = "";
      pwMsg = t("acc_pwChanged");
    } catch (x) {
      const code = x instanceof ApiError ? x.code : "";
      pwErr = code === "wrong_password" ? t("acc_wrongPw") : code === "no_email" ? t("acc_noEmail") : code === "reauth_required" ? t("acc_reauth") : code === "validation" ? t("au_err_validation") : t("au_err_generic");
    }
    busy = false;
  }

  // deleting the account (D-069, artifact boards WebSmazatUcet and WebSmazatAdmin)
  let del = $state<"confirm" | "admin" | null>(null);
  let delPw = $state(""), delErr = $state(""), delBusy = $state(false);
  const delOk = $derived(!me.has_password || delPw.length > 0);
  function openDelete() { del = "confirm"; delPw = delErr = ""; }
  async function deleteAccount(e: SubmitEvent) {
    e.preventDefault();
    if (!delOk || delBusy) return;
    delBusy = true;
    delErr = "";
    try {
      await store.deleteAccount(me.has_password ? delPw : null);
    } catch (x) {
      const code = x instanceof ApiError ? x.code : "";
      if (code === "last_admin") del = "admin";
      else delErr = code === "wrong_password" ? t("del_wrongPw") : x instanceof ApiError && x.status === 429 ? t("au_err_rate") : t("au_err_generic");
    }
    delBusy = false;
  }
  function openUsers() { del = null; store.settingsOpen = false; store.go({ kind: "admin", page: "users" }); }
</script>

<form class="grp" onsubmit={saveName}>
  <!-- an OIDC account takes its name from the identity provider at every sign-in -->
  <label>{t("acc_name")}<input bind:value={name} required maxlength="100" disabled={me.oidc} autocomplete="name" /></label>
  {#if me.email}<div class="ro"><span>{t("acc_email")}</span>{me.email}</div>{/if}
  {#if !me.oidc}
    <div class="row"><button class="btn" disabled={!name.trim() || name.trim() === me.display_name}>{t("acc_save")}</button>{#if nameMsg}<small role="status">{nameMsg}</small>{/if}</div>
  {/if}
</form>

<form class="grp" onsubmit={savePassword}>
  <h3>{t("acc_pwTitle")}</h3>
  <small>{me.has_password ? t("acc_pwHint") : t("acc_pwOidc")}</small>
  {#if me.has_password}
    <label>{t("acc_pwCurrent")}<input type="password" bind:value={current} required maxlength="200" autocomplete="current-password" /></label>
  {/if}
  <label>{t("acc_pwNew")}<input type="password" bind:value={next} required minlength="10" maxlength="200" autocomplete="new-password" /><small>{t("au_pwHint")}</small></label>
  {#if pwErr}<p class="err" role="alert">{pwErr}{#if pwErr === t("acc_reauth")} <a href="/api/v1/auth/web/login?return=/">{t("acc_reauthGo")}</a>{/if}</p>{/if}
  {#if pwMsg}<p class="ok" role="status">{pwMsg}</p>{/if}
  <button class="btn" disabled={busy}>{me.has_password ? t("acc_pwChange") : t("acc_pwSet")}</button>
</form>

<div class="grp">
  <h3>{t("del_title")}</h3>
  <small>{t("del_text")}</small>
  <button class="btn danger" onclick={openDelete}><Icon name="trash" size={16} /> {t("del_open")}</button>
</div>

{#if del}
  <!-- Escape closes only this dialog, not Settings under it -->
  <div class="dback" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !delBusy) del = null; }}
    onkeydown={(e) => { if (e.key === "Escape") { e.stopPropagation(); if (!delBusy) del = null; } }}>
    {#if del === "confirm"}
      <div class="ddlg" out:exit={{ scale: 0.97 }} role="alertdialog" aria-modal="true" aria-labelledby="del-t"><form class="dform" onsubmit={deleteAccount}>
        <span class="warn"><Icon name="alert" size={24} /></span>
        <h2 id="del-t">{t("del_confirm")}</h2>
        <ul>
          <li><Icon name="trash" size={18} /><span>{t("del_data", location.host)}</span></li>
          <li><Icon name="group" size={18} /><span>{t("del_shared")}</span></li>
          <li><Icon name="leave" size={18} /><span>{t("del_devices")}</span></li>
        </ul>
        <button class="btn" type="button" onclick={() => void store.exportData()}><Icon name="download" size={16} /> {t("del_export")}</button>
        {#if me.has_password}
          <!-- svelte-ignore a11y_autofocus -->
          <label>{t("del_password")}<input type="password" bind:value={delPw} maxlength="200" autocomplete="current-password" autofocus /></label>
        {/if}
        {#if delErr}<p class="err" role="alert">{delErr}</p>{/if}
        <div class="acts">
          <button class="btn" type="button" disabled={delBusy} onclick={() => (del = null)}>{t("cancel")}</button>
          <button class="btn danger solid" disabled={!delOk || delBusy}>{t("del_go")}</button>
        </div>
      </form></div>
    {:else}
      <div class="ddlg" out:exit={{ scale: 0.97 }} role="alertdialog" aria-modal="true" aria-labelledby="del-a">
        <span class="warn"><Icon name="alert" size={24} /></span>
        <h2 id="del-a">{t("del_adminTitle")}</h2>
        <p>{t("del_adminText")}</p>
        <small>{t("del_adminHint")}</small>
        <div class="acts">
          <button class="btn" type="button" onclick={() => (del = null)}>{t("close")}</button>
          <button class="btn primary" type="button" onclick={openUsers}>{t("del_users")}</button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .grp{display:grid;gap:0.625rem;max-width:24rem}
  .grp + .grp{margin-top:0.75rem;padding-top:1rem;border-top:1px solid var(--line)}
  h3{font-size:0.9375rem;font-weight:700;margin:0}
  label{display:grid;gap:0.25rem;font-size:0.8125rem;color:var(--muted);font-weight:600}
  label input{font-weight:400;color:var(--ink);font-size:0.9375rem}
  .ro{display:grid;gap:0.25rem;font-size:0.9375rem}
  .ro span{font-size:0.8125rem;color:var(--muted);font-weight:600}
  .row{display:flex;gap:0.75rem;align-items:center}
  .btn{justify-self:start}
  small{color:var(--muted);font-size:0.8125rem;font-weight:400}
  .ok,.err{font-size:0.875rem;margin:0}
  .err{color:var(--red)}
  .danger{color:var(--red);display:inline-flex;align-items:center;gap:0.375rem}
  .danger.solid{background:var(--red);color:#fff;border-color:var(--red)}
  .danger:disabled{opacity:.5}
  .dback{position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:30}
  .ddlg{background:var(--bg);border-radius:16px;padding:1.5rem;width:min(28rem,94vw);max-height:90vh;overflow:auto;display:grid;gap:0.875rem}
  .dform{display:grid;gap:0.875rem}
  .ddlg h2{font-size:1.25rem;font-weight:700;margin:0}
  .ddlg p{margin:0;font-size:0.9375rem;line-height:1.5}
  .warn{color:var(--red)}
  .ddlg ul{list-style:none;margin:0;padding:0;display:grid;gap:0.625rem}
  .ddlg li{display:flex;gap:0.625rem;font-size:0.9375rem;line-height:1.45}
  .ddlg li :global(.i){color:var(--muted);margin-top:0.125rem}
  .dform > .btn:not(.danger){justify-self:start;display:inline-flex;align-items:center;gap:0.375rem}
  .acts{display:flex;justify-content:flex-end;gap:0.5rem;margin-top:0.25rem}
</style>
