<script lang="ts">
  import { api, ApiError } from "../../lib/api";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";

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
      pwErr = code === "wrong_password" ? t("acc_wrongPw") : code === "no_email" ? t("acc_noEmail") : code === "validation" ? t("au_err_validation") : t("au_err_generic");
    }
    busy = false;
  }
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
  {#if pwErr}<p class="err" role="alert">{pwErr}</p>{/if}
  {#if pwMsg}<p class="ok" role="status">{pwMsg}</p>{/if}
  <button class="btn" disabled={busy}>{me.has_password ? t("acc_pwChange") : t("acc_pwSet")}</button>
</form>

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
</style>
