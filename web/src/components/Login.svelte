<script lang="ts">
  import { onMount } from "svelte";
  import { ApiError } from "../lib/api";
  import { t } from "../lib/i18n.svelte";
  import { parseHash, store, type AuthMode } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  // Sign-in, sign-up and the one-time links (D-075). Everything here runs without a session.
  type Cfg = { oidc: { name: string } | null; local: boolean; registration: boolean; mail: boolean; setup: boolean };
  let cfg = $state<Cfg | null>(null);
  const v = $derived(store.view.kind === "auth" ? store.view : { mode: "login" as AuthMode, token: null, error: null });
  const mode = $derived(v.mode);

  let email = $state(""), password = $state(""), name = $state(""), show = $state(false);
  let busy = $state(false), error = $state(""), unverified = $state(false);
  /** A message that belongs to one screen, so it survives the switch to it (reset done → sign-in). */
  let info = $state<{ mode: AuthMode; text: string } | null>(null);
  let invite = $state<{ email: string; name: string | null } | null>(null);
  let verified = $state<"busy" | "ok" | null>(null);

  async function call<T = Record<string, unknown>>(path: string, body?: object): Promise<T> {
    const r = await fetch(`/api/v1${path}`, {
      method: body ? "POST" : "GET", credentials: "same-origin",
      headers: { "x-remio-csrf": "1", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(r.status, r.status === 429 ? "rate" : (data.code ?? "generic"));
    return data as T;
  }
  const msg = (code: string) => (t(`au_err_${code}` as never) as string | undefined) ?? t("au_err_generic");
  const fail = (e: unknown) => {
    const code = e instanceof ApiError ? e.code : "generic";
    error = msg(code);
    unverified = code === "email_unverified";
  };

  onMount(() => { void call<Cfg>("/auth/config").then((c) => (cfg = c)).catch(() => (error = t("errOffline"))); });

  // a fresh screen: clear what the previous one showed, then load what a link needs
  $effect(() => {
    const { mode: m, token, error: e } = v;
    error = e ? msg(e) : "";
    unverified = false;
    invite = null;
    verified = null;
    if (store.me && (m === "login" || m === "register" || m === "forgot")) { location.hash = "#/smart/today"; return; }
    if (m === "invite" && token) {
      void call<{ email: string; name: string | null }>("/auth/invite/check", { token })
        .then((r) => { invite = r; name = r.name ?? ""; email = r.email; }).catch(fail);
    }
    if (m === "verify" && token) {
      verified = "busy";
      void call("/auth/verify", { token }).then(() => (verified = "ok"), (x) => { verified = null; fail(x); });
    }
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    error = "";
    unverified = false;
    try {
      if (mode === "login") {
        await call("/auth/login", { email, password });
        await store.signedIn();
      } else if (mode === "register") {
        const r = await call<{ status?: string }>("/auth/register", { name, email, password });
        if (r.status === "verify_email") { info = { mode: "login", text: t("au_verifySent") }; password = ""; location.hash = "#/login"; }
        else await store.signedIn();
      } else if (mode === "forgot") {
        const r = await call<{ mail: boolean }>("/auth/password/forgot", { email });
        info = { mode: "forgot", text: r.mail ? t("au_forgotSent") : t("au_forgotNoMail") };
      } else if (mode === "invite") {
        await call("/auth/invite/accept", { token: v.token, name, password });
        await store.signedIn();
      } else if (mode === "reset") {
        await call("/auth/password/reset", { token: v.token, password });
        if (store.me) await store.logout(); // every session ended with the old password
        password = "";
        info = { mode: "login", text: t("au_resetDone") };
        location.hash = "#/login";
      }
    } catch (x) { fail(x); }
    busy = false;
  }

  async function resend() {
    try { await call("/auth/verify/resend", { email }); info = { mode: "login", text: t("au_resent") }; unverified = false; error = ""; } catch (x) { fail(x); }
  }

  const TITLE: Record<AuthMode, Parameters<typeof t>[0]> = {
    login: "au_signIn", register: "au_register", forgot: "au_forgotTitle", invite: "au_inviteTitle", reset: "au_resetTitle", verify: "au_verifyTitle",
  };
  const local = $derived(cfg?.local ?? true);
  const linkBroken = $derived((mode === "invite" && !invite) || (mode === "reset" && !local));
</script>

<!-- the store stops listening after sign-out, these screens still follow the address -->
<svelte:window onhashchange={() => (store.view = parseHash(location.hash))} />

<div class="wrap">
  {#if store.accountDeleted}
    <!-- after DELETE /me (D-069, artifact board WebUcetSmazan) -->
    <div class="card" role="status">
      <span class="logo big"><Icon name="check" size={30} /></span>
      <h1>{t("del_doneTitle")}</h1>
      <p class="hint">{t("del_doneText", location.host)}</p>
      <button class="go pri" style="margin-top:1.5rem" onclick={() => { store.accountDeleted = false; location.hash = "#/login"; }}>{t("del_back")}</button>
    </div>
  {:else}
  <div class="card">
    <span class="logo big"><Icon name="check" size={30} /></span>
    <h1>{t(TITLE[mode])}</h1>
    <p class="host">{location.host}</p>

    {#if info?.mode === mode}<p class="ok" role="status">{info.text}</p>{/if}
    {#if error}
      <p class="err" role="alert">{error}</p>
      {#if unverified && cfg?.mail}<button class="link" type="button" onclick={() => void resend()}>{t("au_resend")}</button>{/if}
    {/if}

    {#if mode === "verify"}
      {#if verified === "busy"}<p class="hint" role="status">{t("au_verifying")}</p>
      {:else if verified === "ok"}<p class="ok" role="status">{t("au_verified")}</p>{/if}
      <a class="go pri" href="#/login">{t("au_signIn")}</a>
    {:else if mode === "invite" && !invite && !error}
      <p class="hint" role="status">{t("loading")}</p>
    {:else if !linkBroken && (local || mode === "login")}
      <form onsubmit={submit}>
        {#if mode === "invite" && invite}<p class="hint">{t("au_inviteHint", invite.email)}</p>{/if}
        {#if mode === "forgot"}<p class="hint">{t("au_forgotHint")}</p>{/if}
        {#if mode === "reset"}<p class="hint">{t("au_resetHint")}</p>{/if}
        {#if mode === "register" && cfg?.setup}<p class="hint">{t("au_firstAdmin")}</p>{/if}
        {#if local}
          {#if mode === "register" || mode === "invite"}
            <label>{t("au_name")}<input bind:value={name} required maxlength="100" autocomplete="name" /></label>
          {/if}
          {#if mode === "login" || mode === "register" || mode === "forgot"}
            <label>{t("au_email")}<input type="email" bind:value={email} required maxlength="254" autocomplete={mode === "login" ? "username" : "email"} /></label>
          {/if}
          {#if mode !== "forgot"}
            <label>
              <span class="row2">{mode === "reset" ? t("au_newPw") : t("au_password")}{#if mode === "login"}<a href="#/forgot">{t("au_forgot")}</a>{/if}</span>
              <span class="pw">
                <input type={show ? "text" : "password"} bind:value={password} required
                  minlength={mode === "login" ? 1 : 10} maxlength="200" autocomplete={mode === "login" ? "current-password" : "new-password"} />
                <button type="button" class="eye" aria-label={t("au_showPw")} aria-pressed={show} onclick={() => (show = !show)}><Icon name={show ? "eyeoff" : "eye"} size={18} /></button>
              </span>
              {#if mode !== "login"}<small>{t("au_pwHint")}</small>{/if}
            </label>
          {/if}
          <button class="go pri" disabled={busy || !cfg}>
            {t(mode === "login" ? "au_submit" : mode === "register" ? "au_register" : mode === "forgot" ? "au_send" : mode === "invite" ? "au_accept" : "au_resetSave")}
          </button>
        {/if}
        {#if mode === "login" && cfg?.oidc}
          {#if local}<div class="or">{t("au_or")}</div>{/if}
          <a class="go {local ? 'sec' : 'pri'}" href="/api/v1/auth/web/login?return=/">{t("au_with", cfg.oidc.name)}</a>
        {/if}
      </form>
    {/if}

    {#if mode === "login" && local && cfg?.registration}
      <p class="foot">{t("au_noAccount")} <a href="#/register">{t("au_create")}</a></p>
    {:else if mode === "register"}
      <p class="foot">{t("au_haveAccount")} <a href="#/login">{t("au_signIn")}</a></p>
    {:else if mode !== "login" && mode !== "verify"}
      <p class="foot"><a href="#/login">{t("au_back")}</a></p>
    {/if}
  </div>
{/if}
</div>

<style>
  .wrap{min-height:100%;display:grid;place-items:center;padding:1.5rem;background:var(--fill)}
  .card{width:100%;max-width:25rem;background:var(--bg);border-radius:22px;padding:2.5rem 2rem;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.08)}
  .big{width:56px;height:56px;border-radius:16px;margin:0 auto 1.25rem}
  .big :global(.i){stroke-width:2.6}
  h1{font-size:1.625rem;font-weight:800;letter-spacing:-.02em}
  .host{color:var(--muted);margin:0.375rem 0 1.5rem;font-size:0.9375rem}
  form{display:grid;gap:0.875rem;text-align:left}
  label{display:grid;gap:0.375rem;font-size:0.8125rem;font-weight:600;color:var(--muted)}
  label input{font-size:1rem;font-weight:400;color:var(--ink);min-height:44px;width:100%}
  small{font-weight:400}
  .row2{display:flex;justify-content:space-between;align-items:baseline}
  .row2 a,.foot a,.link{color:var(--accent);font-weight:500;text-decoration:none}
  .pw{position:relative;display:block}
  .pw input{padding-right:2.75rem}
  .eye{position:absolute;right:0.25rem;top:50%;transform:translateY(-50%);width:36px;height:36px;display:grid;place-items:center;border-radius:8px;color:var(--muted)}
  .go{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:12px;font-size:1rem;font-weight:600;text-decoration:none;transition:transform 140ms var(--ease-out),background-color 140ms ease;width:100%}
  .go.pri{background:var(--accent);color:#fff;margin-top:0.25rem}
  .go.sec{background:var(--fill);color:var(--ink)}
  .go:disabled{opacity:.6}
  .go:active{transform:scale(.97)}
  .or{display:flex;align-items:center;gap:0.75rem;color:var(--muted);font-size:0.8125rem}
  .or::before,.or::after{content:"";flex:1;height:1px;background:var(--line)}
  .hint{color:var(--muted);font-size:0.875rem;line-height:1.5;margin:0}
  .ok,.err{font-size:0.875rem;line-height:1.5;border-radius:10px;padding:0.625rem 0.75rem;margin:0 0 1rem;text-align:left}
  .ok{background:color-mix(in srgb,var(--green) 14%,var(--bg))}
  .err{background:color-mix(in srgb,var(--red) 12%,var(--bg));color:var(--red)}
  .link{margin:-0.5rem 0 1rem;font-size:0.875rem}
  .foot{color:var(--muted);font-size:0.875rem;margin-top:1.375rem}
  .card{transition:opacity 240ms var(--ease-out),transform 240ms var(--ease-out)}
  @starting-style{.card{opacity:0;transform:translateY(8px)}}
  @media (prefers-reduced-motion:reduce){.go:active{transform:none}@starting-style{.card{transform:none}}}
</style>
