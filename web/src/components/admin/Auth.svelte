<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../../lib/api";
  import { day, errText, ta, type AuthState, type Invite } from "../../lib/admin";
  import { t } from "../../lib/i18n.svelte";
  import Icon from "../Icon.svelte";

  let s = $state<AuthState | null>(null);
  let invites = $state<Invite[]>([]);
  let error = $state("");
  let email = $state(""), name = $state(""), busy = $state(false);
  /** The link is shown only right after it was made: the server keeps just its hash. */
  let made = $state<{ who: string; url: string; sent: boolean } | null>(null);
  let copied = $state(false);

  const fail = (e: unknown) => (error = errText(e instanceof ApiError ? e.code : ""));
  const loadInvites = () => api<Invite[]>("/admin/invites").then((r) => (invites = r)).catch(fail);
  onMount(() => { void api<AuthState>("/admin/auth").then((r) => (s = r)).catch(fail); void loadInvites(); });

  async function set(patch: Partial<Pick<AuthState, "local" | "registration" | "verify_email">>) {
    error = "";
    try { s = await api<AuthState>("/admin/auth", { method: "PATCH", body: patch }); } catch (e) { fail(e); }
  }

  async function invite(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = "";
    copied = false;
    try {
      const r = await api<{ url: string; sent: boolean; email: string; name: string | null }>("/admin/invites", { method: "POST", body: { email, ...(name.trim() ? { name: name.trim() } : {}) } });
      made = { who: r.name ?? r.email, url: r.url, sent: r.sent };
      email = name = "";
      await loadInvites();
    } catch (x) { fail(x); }
    busy = false;
  }

  async function cancel(i: Invite) {
    try { await api(`/admin/invites/${i.id}`, { method: "DELETE" }); await loadInvites(); } catch (e) { fail(e); }
  }

  async function copy(url: string) {
    await navigator.clipboard.writeText(url).then(() => (copied = true)).catch(() => {});
  }
</script>

<h1>{ta("auth")}</h1>
<p class="muted">{ta("authHint")}</p>
{#if error}<p class="msg" role="alert">{error}</p>{/if}
{#if s}
  <div class="grid2">
    <div class="card">
      <h3>{ta("methods")}</h3>
      <label class="sw"><span><b>{ta("local")}</b><small>{ta("localHint")}</small></span>
        <input type="checkbox" role="switch" checked={s.local} disabled={s.local && !s.can_disable_local} onchange={(e) => void set({ local: e.currentTarget.checked })} /></label>
      {#if s.oidc}
        <div class="sw"><span><b>{s.oidc.name} (OIDC)</b><small>{s.oidc.issuer} · {ta("oidcSet")}</small></span><span class="tag ok">{ta("on")}</span></div>
      {:else}<p class="note">{ta("oidcNone")}</p>{/if}
      <p class="note">{ta("localNote")}</p>
    </div>
    <div class="card">
      <h3>{ta("registration")}</h3>
      <label class="sw"><span><b>{ta("openReg")}</b><small>{ta("openRegHint")}</small></span>
        <input type="checkbox" role="switch" checked={s.registration} disabled={!s.local} onchange={(e) => void set({ registration: e.currentTarget.checked })} /></label>
      <label class="sw"><span><b>{ta("verify")}</b><small>{ta("verifyHint")}</small></span>
        <input type="checkbox" role="switch" checked={s.verify_email} disabled={!s.smtp && !s.verify_email} onchange={(e) => void set({ verify_email: e.currentTarget.checked })} /></label>
      <p class="note">{s.smtp ? ta("smtpOk") : ta("noSmtp")}</p>
    </div>
  </div>

  {#if s.local}
    <div class="grid2">
      <div class="card">
        <h3>{ta("invite")}</h3>
        <form class="inv" onsubmit={invite}>
          <label>{ta("email")}<input type="email" bind:value={email} required maxlength="254" /></label>
          <label>{t("au_name")}<input bind:value={name} maxlength="100" /></label>
          <button class="btn primary" disabled={busy}><Icon name="invite" size={16} /> {ta("inviteCreate")}</button>
        </form>
        {#if made}
          <div class="made" role="status">
            <b>{ta("inviteFor", made.who)}</b>
            <div class="url"><code>{made.url}</code><button class="btn" type="button" onclick={() => void copy(made!.url)}><Icon name="copy" size={16} /> {copied ? ta("copied") : ta("copy")}</button></div>
            <small>{made.sent ? ta("inviteSent") : ta("inviteOnce")}</small>
          </div>
        {/if}
      </div>
      <div class="card">
        <h3>{ta("pending")} <span class="tag">{invites.length}</span></h3>
        {#each invites as i (i.id)}
          <div class="svc"><span>{i.name ? `${i.name} · ` : ""}{i.email}<small> · {ta("expires")} {day(i.expires_at)}</small></span>
            <button class="btn" onclick={() => void cancel(i)}>{ta("cancelInvite")}</button></div>
        {:else}<p class="note">{ta("noPending")}</p>{/each}
        <h3 class="sp">{ta("forgotTitle")}</h3>
        <p class="note">{ta("forgotHint")}</p>
      </div>
    </div>
  {/if}
{:else if !error}<p class="muted" role="status">{ta("loading")}</p>{/if}

<style>
  .sw{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:0.625rem 0;border-top:1px solid var(--line)}
  .sw:first-of-type{border-top:0;padding-top:0}
  .sw > span:first-child{display:grid;gap:2px;font-size:0.875rem}
  .sw small,.svc small{color:var(--muted);font-size:0.8125rem;overflow-wrap:anywhere}
  .sw input{width:auto}
  .inv{display:grid;gap:0.625rem}
  .inv label{display:grid;gap:0.25rem;font-size:0.75rem;font-weight:600;color:var(--muted)}
  .inv label input{font-size:0.9375rem;font-weight:400;color:var(--ink)}
  .inv .btn{justify-self:start;display:inline-flex;align-items:center;gap:0.375rem}
  .made{display:grid;gap:0.5rem;margin-top:0.875rem;padding:0.875rem;border-radius:12px;background:var(--fill);font-size:0.875rem}
  .url{display:flex;gap:0.5rem;align-items:center}
  .url code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.8125rem}
  .url .btn{display:inline-flex;align-items:center;gap:0.375rem;flex:none}
  .made small{color:var(--muted)}
  .svc{align-items:center}
  .sp{margin-top:1rem}
</style>
