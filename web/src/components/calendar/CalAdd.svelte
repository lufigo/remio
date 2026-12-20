<script lang="ts">
  import { onMount } from "svelte";
  import { t } from "../../lib/i18n.svelte";
  import { exit } from "../../lib/motion";
  import { store, type CalDavAccount, type CalDavRemote } from "../../lib/store.svelte";

  /** Adding a calendar from outside (D-093, D-104): an address to subscribe to, holidays of a country, or a CalDAV account. */
  const kind = $derived(store.calAdd!);
  let error = $state<string | null>(null);
  let busy = $state(false);
  const close = () => { store.calAdd = null; };
  /** Error codes of the three endpoints as one sentence each; unknown ones get the generic text. */
  const errOf = (code: string) => (t(`calErr_${code.replace(/^(feed|caldav)_/, "")}` as never) as string | undefined) ?? t("errGeneric");

  // subscription
  let url = $state(""), name = $state("");
  async function subscribe(e: SubmitEvent) {
    e.preventDefault();
    busy = true; error = null;
    const code = await store.subscribe({ url: url.trim(), ...(name.trim() ? { name: name.trim() } : {}) });
    busy = false;
    if (code) error = errOf(code);
  }

  // holidays
  let regions = $state<{ code: string; name: string }[] | null>(null);
  let region = $state("");
  async function holidays(e: SubmitEvent) {
    e.preventDefault();
    if (!region) return;
    busy = true; error = null;
    const code = await store.addHolidays(region);
    busy = false;
    if (code) error = errOf(code);
  }

  // CalDAV: sign in (or pick a connected account), then choose calendars
  let accounts = $state<CalDavAccount[]>([]);
  let user = $state(""), password = $state("");
  let account = $state<{ id: string; host: string; remote: CalDavRemote[] } | null>(null);
  let chosen = $state<Set<string>>(new Set());
  async function signIn(e: SubmitEvent) {
    e.preventDefault();
    busy = true; error = null;
    const r = await store.caldavSignIn({ url: url.trim(), username: user.trim(), password });
    busy = false;
    password = ""; // never kept in the page longer than the request
    if ("error" in r) { error = errOf(r.error); return; }
    pick(r.account.id, r.account.host, r.account.remote);
  }
  function pick(id: string, host: string, remote: CalDavRemote[]) {
    account = { id, host, remote };
    chosen = new Set(remote.filter((x) => !x.connected).map((x) => x.url));
  }
  async function openAccount(a: CalDavAccount) {
    busy = true; error = null;
    try { pick(a.id, a.host, await store.caldavRemote(a.id)); } catch (e) { error = errOf((e as { code?: string }).code ?? ""); }
    busy = false;
  }
  async function connect() {
    if (!account) return;
    busy = true; error = null;
    const code = await store.caldavConnect(account.id, account.remote.filter((x) => chosen.has(x.url)));
    busy = false;
    if (code) error = errOf(code);
  }

  let first = $state<HTMLInputElement | HTMLSelectElement>();
  onMount(async () => {
    first?.focus();
    if (kind === "holidays") {
      try {
        regions = await store.holidayRegions();
        const guess = (navigator.language.split("-")[1] ?? "").toUpperCase();
        region = regions.find((r) => r.code.toUpperCase() === guess)?.code ?? regions[0]?.code ?? "";
      } catch { regions = []; error = t("errGeneric"); }
    }
    if (kind === "caldav") { try { accounts = await store.caldavAccounts(); } catch { accounts = []; } }
  });
  const TITLE = { subscription: "calAddSub", holidays: "calAddHolidays", caldav: "calAddCaldav" } as const;
</script>

<div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !busy) close(); }}
  onkeydown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
  <div class="dlg" out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-labelledby="add-t">
    <h2 id="add-t">{t(TITLE[kind]).replace(/…$/, "")}</h2>

    {#if kind === "subscription"}
      <form onsubmit={subscribe}>
        <p class="hint">{t("calSubHint")}</p>
        <label class="fld"><span>{t("calSubUrl")}</span><input bind:this={first} bind:value={url} type="url" inputmode="url" required maxlength="2048" placeholder="https://… / webcal://…" autocomplete="off" /></label>
        <label class="fld"><span>{t("calName")}</span><input bind:value={name} maxlength="200" placeholder={t("calSubNameAuto")} /></label>
        {#if error}<p class="err" role="alert">{error}</p>{/if}
        <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy || !url.trim()}>{busy ? t("calSubLoading") : t("calSubscribe")}</button></div>
      </form>

    {:else if kind === "holidays"}
      <form onsubmit={holidays}>
        <p class="hint">{t("calHolidaysHint")}</p>
        <label class="fld"><span>{t("calCountry")}</span>
          <select bind:this={first} bind:value={region} disabled={!regions?.length}>
            {#each regions ?? [] as r (r.code)}<option value={r.code}>{r.name}</option>{/each}
          </select></label>
        {#if error}<p class="err" role="alert">{error}</p>{/if}
        <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy || !region}>{t("calAdd")}</button></div>
      </form>

    {:else if account}
      <p class="hint">{t("calCaldavChoose", account.host)}</p>
      <ul class="cals">
        {#each account.remote as r (r.url)}
          <li><label class:dim={r.connected}>
            <input type="checkbox" checked={r.connected || chosen.has(r.url)} disabled={r.connected}
              onchange={(e) => { const s = new Set(chosen); if (e.currentTarget.checked) s.add(r.url); else s.delete(r.url); chosen = s; }} />
            <span class="dot" style:background={r.color ?? "var(--muted)"} aria-hidden="true"></span>
            <span class="nm">{r.name}</span>
            {#if r.connected}<small>{t("calCaldavConnected")}</small>{:else if r.read_only}<small>{t("roleRead")}</small>{/if}
          </label></li>
        {:else}<li class="hint">{t("calCaldavNone")}</li>{/each}
      </ul>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy || !chosen.size} onclick={() => void connect()}>{busy ? t("calSubLoading") : t("calCaldavConnect", String(chosen.size))}</button></div>

    {:else}
      {#if accounts.length}
        <ul class="cals">
          {#each accounts as a (a.id)}
            <li><button class="acc" disabled={busy} onclick={() => void openAccount(a)}><span class="nm">{a.username}</span><small>{a.host}</small></button></li>
          {/each}
        </ul>
        <p class="or">{t("calCaldavOther")}</p>
      {/if}
      <form onsubmit={signIn}>
        <p class="hint">{t("calCaldavHint")}</p>
        <label class="fld"><span>{t("calCaldavServer")}</span><input bind:this={first} bind:value={url} required maxlength="2048" placeholder="https://cloud.example.com" autocomplete="url" inputmode="url" /></label>
        <label class="fld"><span>{t("calCaldavUser")}</span><input bind:value={user} required maxlength="500" autocomplete="username" /></label>
        <label class="fld"><span>{t("calCaldavPassword")}</span><input bind:value={password} type="password" required maxlength="1000" autocomplete="current-password" /></label>
        <p class="hint">{t("calCaldavPwHint")}</p>
        {#if error}<p class="err" role="alert">{error}</p>{/if}
        <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy}>{busy ? t("calSubLoading") : t("calCaldavSignIn")}</button></div>
      </form>
    {/if}
  </div>
</div>

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.32);display:grid;place-items:center;z-index:20;transition:opacity 180ms var(--ease-out)}
  .dlg{background:var(--bg);border-radius:16px;padding:1.25rem;width:min(30rem,94vw);max-height:86vh;display:grid;gap:0.625rem;overflow:auto;box-shadow:0 20px 48px rgba(0,0,0,.24)}
  h2{font-size:1.0625rem}
  form{display:grid;gap:0.625rem}
  .fld{display:grid;grid-template-columns:7rem 1fr;align-items:center;gap:0.5rem;font-size:0.8125rem}
  .fld span{color:var(--muted)}
  .hint{font-size:0.75rem;color:var(--muted);line-height:1.4}
  .err{font-size:0.8125rem;color:var(--red)}
  .acts{display:flex;justify-content:flex-end;gap:0.5rem}
  .cals{list-style:none;margin:0;padding:0;border-radius:10px;background:var(--fill);max-height:16rem;overflow:auto}
  .cals li+li{border-top:1px solid var(--line)}
  .cals label,.acc{display:flex;align-items:center;gap:0.5rem;padding:0.5rem 0.625rem;font-size:0.875rem;width:100%;text-align:left}
  .cals li.hint{padding:0.625rem}
  .cals input{padding:0;flex:none}
  .dot{width:0.625rem;height:0.625rem;border-radius:3px;flex:none}
  .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .cals small{color:var(--muted);font-size:0.75rem}
  .dim{opacity:.6}
  .or{font-size:0.75rem;color:var(--muted)}
</style>
