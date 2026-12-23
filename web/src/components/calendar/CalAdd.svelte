<script lang="ts">
  import { untrack } from "svelte";
  import { CAL_COLORS } from "../../lib/calendar";
  import { t } from "../../lib/i18n.svelte";
  import { store, type CalDavAccount, type CalDavRemote } from "../../lib/store.svelte";
  import { ALLDAY_CHOICES, alarmText, TIMED_CHOICES } from "./alarms";
  import CalWindow from "./CalWindow.svelte";
  import Swatches from "./Swatches.svelte";

  /** Adding a calendar (D-093, D-104): a new one, an address to subscribe to, holidays of a country, a CalDAV account or a .ics file. */
  const kind = $derived(store.calAdd!);
  let error = $state<string | null>(null);
  let busy = $state(false);
  const close = () => { store.calAdd = null; };
  /** Error codes of the three endpoints as one sentence each; unknown ones get the generic text. */
  const errOf = (code: string) => (t(`calErr_${code.replace(/^(feed|caldav)_/, "")}` as never) as string | undefined) ?? t("errGeneric");

  // a new calendar
  const owned = $derived(store.calendars.filter((c) => c.role === "owner"));
  let color = $state(CAL_COLORS[(store.calendars.length + 1) % CAL_COLORS.length]!);
  let timed = $state("-15"), allDay = $state("none");
  async function create(e: SubmitEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n || busy) return;
    busy = true;
    await store.createCalendar(n, color, { timed: timed === "none" ? [] : [Number(timed)], all_day: allDay === "none" ? [] : [Number(allDay)] });
    busy = false;
    close();
  }

  // subscription
  let url = $state(""), name = $state(""), refresh = $state(60);
  let subColor = $state("");
  async function subscribe(e: SubmitEvent) {
    e.preventDefault();
    busy = true; error = null;
    const code = await store.subscribe({ url: url.trim(), ...(name.trim() ? { name: name.trim() } : {}) });
    busy = false;
    if (code) { error = errOf(code); return; }
    // the new calendar is open now: the colour and the interval picked here go onto it
    const c = store.calShareId ? store.calMap.get(store.calShareId) : null;
    if (!c) return;
    if (subColor) store.updateCalendar(c, { color: subColor });
    if (refresh !== 60) void store.setSubscription(c.id, refresh);
  }

  // a .ics file (D-093): the preview takes over
  const targets = $derived(store.calendars.filter((c) => c.kind === "local" && (c.role === "owner" || c.role === "write")));
  let into = $state("");
  const target = $derived(targets.find((c) => c.id === into) ?? targets.find((c) => c.id === store.defaultCalendar?.id) ?? targets[0] ?? null);
  function pickFile() {
    const calendarId = target?.id;
    if (!calendarId) return;
    const input = Object.assign(document.createElement("input"), { type: "file", accept: ".ics,text/calendar" });
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const ics = await f.text();
      close();
      store.calImport = { name: f.name, ics, calendarId };
    };
    input.click();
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

  async function load(k: typeof kind) {
    if (k === "holidays" && !regions) {
      try {
        regions = await store.holidayRegions();
        const guess = (navigator.language.split("-")[1] ?? "").toUpperCase();
        region = regions.find((r) => r.code.toUpperCase() === guess)?.code ?? regions[0]?.code ?? "";
      } catch { regions = []; error = t("errGeneric"); }
    }
    if (k === "caldav") { try { accounts = await store.caldavAccounts(); } catch { accounts = []; } }
  }
  $effect(() => { const k = kind; untrack(() => void load(k)); });
  function tab(id: string) { error = null; account = null; url = ""; password = ""; store.calAdd = id as typeof kind; }
  const TABS = $derived([
    { id: "new", label: t("calTabNew"), icon: "plus" as const },
    { id: "subscription", label: t("calTabUrl"), icon: "world" as const },
    { id: "holidays", label: t("calTabHolidays"), icon: "flag" as const },
    { id: "caldav", label: t("calTabCaldav"), icon: "server" as const },
    { id: "file", label: t("calTabFile"), icon: "file" as const },
  ]);
  const TITLE = $derived({ new: t("calTabNew"), subscription: t("calSubTitle"), holidays: t("calTabHolidays"), caldav: t("calTabCaldav"), file: t("calTabFile") }[kind]);
  const INTERVALS = [15, 30, 60, 180, 360, 720, 1440];
</script>

<CalWindow label={t("calAddCal")} tabs={TABS} tab={kind} title={TITLE} onpick={tab} onclose={() => { if (!busy) close(); }}>
  {#if kind === "new"}
    <form onsubmit={create}>
      <div class="card">
        <label class="fld"><span class="l">{t("calName")}</span><input bind:value={name} maxlength="200" required /></label>
        <div class="fld"><span class="l">{t("calColor")}</span><Swatches value={color} onpick={(c) => (color = c)} /></div>
      </div>
      <p class="gl">{t("calDefaultsNew")}</p>
      <div class="card">
        <label class="fld"><span class="l">{t("calAlarm")}</span>
          <select bind:value={timed}><option value="none">{t("calNone")}</option>{#each TIMED_CHOICES as v (v)}<option value={String(v)}>{alarmText(v, false)}</option>{/each}</select></label>
        <label class="fld"><span class="l">{t("calAlarmAllDayShort")}</span>
          <select bind:value={allDay}><option value="none">{t("calNone")}</option>{#each ALLDAY_CHOICES as v (v)}<option value={String(v)}>{alarmText(v, true)}</option>{/each}</select></label>
      </div>
      <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy || !name.trim()}>{t("create")}</button></div>
    </form>

  {:else if kind === "subscription"}
    <form onsubmit={subscribe}>
      <div class="card">
        <label class="fld"><span class="l">{t("calSubUrl")}</span><input bind:value={url} type="url" inputmode="url" required maxlength="2048" placeholder="webcal://…" autocomplete="off" /></label>
        <label class="fld"><span class="l">{t("calName")}</span><input bind:value={name} maxlength="200" placeholder={t("calSubNameAuto")} /></label>
        <div class="fld"><span class="l">{t("calColor")}</span><Swatches value={subColor || CAL_COLORS[0]!} onpick={(c) => (subColor = c)} /></div>
      </div>
      <p class="hint">{t("calSubHint")}</p>
      <div class="card">
        <label class="fld"><span class="l">{t("calRefreshShort")}</span>
          <select bind:value={refresh}>{#each INTERVALS as m (m)}<option value={m}>{t(m < 60 ? "calEveryMin" : m < 1440 ? "calEveryHours" : "calEveryDay", String(m < 60 ? m : m / 60))}</option>{/each}</select></label>
      </div>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy || !url.trim()}>{busy ? t("calSubLoading") : t("calSubscribe")}</button></div>
    </form>

  {:else if kind === "holidays"}
    <form onsubmit={holidays}>
      <div class="card">
        <label class="fld"><span class="l">{t("calCountry")}</span>
          <select bind:value={region} disabled={!regions?.length}>{#each regions ?? [] as r (r.code)}<option value={r.code}>{r.name}</option>{/each}</select></label>
      </div>
      <p class="hint">{t("calHolidaysHint")}</p>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy || !region}>{t("calAdd")}</button></div>
    </form>

  {:else if kind === "file"}
    <div class="card">
      <label class="fld"><span class="l">{t("calImportInto")}</span>
        <select value={target?.id ?? ""} onchange={(e) => (into = e.currentTarget.value)}>{#each targets as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    </div>
    <p class="hint">{t("calFileHint")}</p>
    <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={!target} onclick={pickFile}>{t("calChooseFile")}</button></div>

  {:else if account}
    <p class="hint">{t("calCaldavChoose", account.host)}</p>
    <div class="card">
      {#each account.remote as r (r.url)}
        <label class="fld">
          <input type="checkbox" checked={r.connected || chosen.has(r.url)} disabled={r.connected}
            onchange={(e) => { const s = new Set(chosen); if (e.currentTarget.checked) s.add(r.url); else s.delete(r.url); chosen = s; }} />
          <span class="dot" style:background={r.color ?? "var(--muted)"} aria-hidden="true"></span>
          <span class="grow">{r.name}</span>
          {#if r.connected}<small>{t("calCaldavConnected")}</small>{:else if r.read_only}<small>{t("roleRead")}</small>{/if}
        </label>
      {:else}<p class="fld">{t("calCaldavNone")}</p>{/each}
    </div>
    {#if error}<p class="err" role="alert">{error}</p>{/if}
    <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy || !chosen.size} onclick={() => void connect()}>{busy ? t("calSubLoading") : t("calCaldavConnect", String(chosen.size))}</button></div>

  {:else}
    {#if accounts.length}
      <div class="card">
        {#each accounts as a (a.id)}
          <button class="fld" disabled={busy} onclick={() => void openAccount(a)}><span class="grow">{a.username}</span><small>{a.host}</small></button>
        {/each}
      </div>
      <p class="gl">{t("calCaldavOther")}</p>
    {/if}
    <form onsubmit={signIn}>
      <div class="card">
        <label class="fld"><span class="l">{t("calCaldavServer")}</span><input bind:value={url} required maxlength="2048" placeholder="https://cloud.example.com" autocomplete="url" inputmode="url" /></label>
        <label class="fld"><span class="l">{t("calCaldavUser")}</span><input bind:value={user} required maxlength="500" autocomplete="username" /></label>
        <label class="fld"><span class="l">{t("calCaldavPassword")}</span><input bind:value={password} type="password" required maxlength="1000" autocomplete="current-password" /></label>
      </div>
      <p class="hint">{t("calCaldavHint")}</p>
      <p class="hint">{t("calCaldavPwHint")}</p>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <div class="acts"><button type="button" class="btn" onclick={close}>{t("cancel")}</button><button class="btn primary" disabled={busy}>{busy ? t("calSubLoading") : t("calCaldavSignIn")}</button></div>
    </form>
  {/if}
</CalWindow>

<style>
  .dot{width:0.625rem;height:0.625rem;border-radius:3px;flex:none}
  small{color:var(--muted);font-size:0.75rem}
</style>
