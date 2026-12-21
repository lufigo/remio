<script lang="ts">
  import { t } from "../../lib/i18n.svelte";
  import { store, type CalDavState, type CalMember, type CalRole, type IcsFeed, type Subscription } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import CalWindow from "./CalWindow.svelte";
  import Swatches from "./Swatches.svelte";
  import { ALLDAY_CHOICES, alarmText, TIMED_CHOICES } from "./alarms";

  /** Settings of one calendar (design "Nastavení kalendáře"): general, sharing with the ICS link, and the source (D-091 to D-093). */
  let tab = $state("general");
  const mine = $derived(store.calendars.filter((x) => x.role === "owner"));
  const close = () => { store.calShareId = null; };
  function rename(v: string) { if (c && v.trim() && v.trim() !== c.name) store.updateCalendar(c, { name: v.trim() }); }
  function deleteCal() { if (!c) return; const x = c; close(); store.deleteCalendar(x); }
  const c = $derived(store.calShareId ? store.calMap.get(store.calShareId) ?? null : null);
  $effect(() => { if (store.calShareId && store.calReady && !c) store.calShareId = null; }); // deleted, or left
  const owner = $derived(c?.role === "owner");

  let members = $state<CalMember[] | null>(null);
  let feed = $state<IcsFeed | null>(null);
  /** Shown only right after issuing (D-103): the server keeps a hash, not the link. */
  let fresh = $state<{ url: string; webcal_url: string } | null>(null);
  let copied = $state(false);
  let swapping = $state(false);
  let asking = $state<"replace" | null>(null);

  async function load(id: string) {
    members = null; feed = null; fresh = null; asking = null;
    try { members = await store.calMembers(id); } catch { members = []; }
    if (store.calMap.get(id)?.role === "owner") { try { feed = await store.icsFeed(id); } catch { feed = null; } }
  }
  $effect(() => { if (store.calShareId) void load(store.calShareId); });
  $effect(() => { void store.calShareId; tab = "general"; });
  const TABS = $derived([
    { id: "general", label: t("calTabGeneral"), icon: "settings" as const },
    { id: "sharing", label: t("calTabSharing"), icon: "group" as const },
    ...(c && c.kind !== "local" ? [{ id: "source", label: t("calSource"), icon: "server" as const }] : []),
  ]);

  // where the events come from (D-093, D-104): the state is reloaded whenever a sync changes the calendar record
  let sub = $state<Subscription | null>(null);
  let dav = $state<CalDavState | null>(null);
  let srcBusy = $state(false);
  let newPw = $state(""), pwErr = $state<string | null>(null);
  $effect(() => {
    const id = c?.id, kind = c?.kind;
    void c?.syncedAt; void c?.syncError;
    sub = null; dav = null;
    if (!id) return;
    if (kind === "subscription") store.subscription(id).then((r) => (sub = r), () => (sub = null));
    if (kind === "caldav") store.caldavState(id).then((r) => (dav = r), () => (dav = null));
  });
  async function refreshNow() {
    if (!c) return;
    srcBusy = true;
    if (c.kind === "subscription") { const r = await store.refreshSubscription(c.id); if (r) sub = r; }
    else if (c.kind === "caldav" && (await store.caldavSync(c.id))) { try { dav = await store.caldavState(c.id); } catch { /* shown on the next change */ } }
    srcBusy = false;
  }
  async function setRefresh(min: number) { if (c) { const r = await store.setSubscription(c.id, min); if (r) sub = r; } }
  async function savePassword(e: SubmitEvent) {
    e.preventDefault();
    if (!dav?.account_id || !c) return;
    srcBusy = true; pwErr = null;
    const code = await store.caldavPassword(dav.account_id, newPw);
    newPw = "";
    srcBusy = false;
    if (code) pwErr = (t(`calErr_${code.replace(/^caldav_/, "")}` as never) as string | undefined) ?? t("errGeneric");
    else await refreshNow();
  }
  function disconnect() {
    if (dav?.account_id && confirm(t("calCaldavDisconnectQ", dav.host))) void store.caldavDisconnect(dav.account_id);
  }
  const INTERVALS = [15, 30, 60, 180, 360, 720, 1440];
  const errText = (code: string | null) => (code ? ((t(`calErr_${code}` as never) as string | undefined) ?? t("errGeneric")) : null);

  // finding people, debounced; results older than the latest query are dropped
  let q = $state("");
  let role = $state<CalRole>("read");
  let found = $state<{ id: string; display_name: string }[] | null>(null);
  $effect(() => {
    const v = q.trim();
    if (v.length < 2) { found = null; return; }
    const h = setTimeout(async () => {
      try { const r = await store.searchUsers(v); if (v === q.trim()) found = r.filter((u) => !members?.some((m) => m.user_id === u.id)); } catch { found = []; }
    }, 250);
    return () => clearTimeout(h);
  });
  async function invite(userId: string) { if (c && (await store.addCalMember(c.id, userId, role))) { q = ""; await load(c.id); } }
  async function setRole(m: CalMember, r: CalRole) { if (c && (await store.setCalRole(c.id, m.user_id, r))) m.role = r; }
  async function remove(m: CalMember) { if (c && (await store.removeCalMember(c.id, m.user_id))) members = members?.filter((x) => x.user_id !== m.user_id) ?? null; }
  function leave() { if (c && confirm(t("calConfirmLeave", c.name))) void store.removeCalMember(c.id, store.me!.id); }

  async function issue(detail: "full" | "busy") {
    if (!c) return;
    asking = null;
    const r = await store.issueIcs(c.id, { detail });
    if (r) { fresh = { url: r.url, webcal_url: r.webcal_url }; feed = r; copied = false; }
  }
  async function setDetail(detail: "full" | "busy") { if (c) { const r = await store.patchIcs(c.id, { detail }); if (r) feed = r; } }
  async function stop() { if (c && (await store.deleteIcs(c.id))) { feed = feed ? { ...feed, enabled: false, detail: null } : null; fresh = null; } }
  async function copy() {
    if (!fresh) return;
    await navigator.clipboard?.writeText(fresh.url).catch(() => {});
    // the label swaps through a short blur, and back after 1.5 s (D-102)
    const swap = (v: boolean) => { swapping = true; setTimeout(() => { copied = v; swapping = false; }, 100); };
    swap(true);
    setTimeout(() => swap(false), 1500);
  }

  const ROLES: CalRole[] = ["write", "read", "busy"];
  const ROLE_LABEL = { write: "roleWriteFull", read: "roleReadFull", busy: "roleBusyFull" } as const;
  const when = (s: string | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : t("calNever"));
  const first = (a: number[]) => (a.length ? String(a[0]) : "none");
  const setAlarm = (kind: "timed" | "all_day", v: string) => {
    if (!c) return;
    const next = { ...c.defaultAlarms, [kind]: v === "none" ? [] : [Number(v)] };
    store.setCalendarPersonal(c, { default_alarms: next });
  };
</script>

{#if c}
  <CalWindow label={`${owner ? t("calShareSettings") : t("calSettings")}: ${c.name}`} tabs={TABS} {tab} title={TABS.find((x) => x.id === tab)?.label ?? ""} onpick={(id) => (tab = id)} onclose={() => { if (!asking) close(); }}>
    {#snippet head()}
      <div class="who"><span class="dot" style:background={c.color} aria-hidden="true"></span><b>{c.name}</b></div>
    {/snippet}

    {#if tab === "general"}
      <div class="card">
        {#if owner}
          {#key c.name}<label class="fld"><span class="l">{t("calName")}</span><input value={c.name} maxlength="200" onblur={(e) => rename(e.currentTarget.value)} onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>{/key}
          <div class="fld"><span class="l">{t("calColor")}</span><Swatches value={c.color} onpick={(color) => store.updateCalendar(c!, { color })} /></div>
        {:else}
          <div class="fld"><span class="l">{t("calColor")}</span><Swatches value={c.color} onpick={(color) => store.setCalendarPersonal(c!, { color })} /></div>
        {/if}
      </div>
      {#if c.role !== "busy"}
        <p class="gl">{t("calOnlyMe")}</p>
        <div class="card">
          <label class="fld"><span class="l">{t("calAlarm")}</span>
            <select value={first(c.defaultAlarms.timed)} onchange={(e) => setAlarm("timed", e.currentTarget.value)}>
              <option value="none">{t("calNone")}</option>
              {#each TIMED_CHOICES as v (v)}<option value={String(v)}>{alarmText(v, false)}</option>{/each}
            </select></label>
          <label class="fld"><span class="l">{t("calAlarmAllDayShort")}</span>
            <select value={first(c.defaultAlarms.all_day)} onchange={(e) => setAlarm("all_day", e.currentTarget.value)}>
              <option value="none">{t("calNone")}</option>
              {#each ALLDAY_CHOICES as v (v)}<option value={String(v)}>{alarmText(v, true)}</option>{/each}
            </select></label>
        </div>
        <p class="hint">{t("calDefaultHint")}</p>
      {/if}
      {#if c.shared}
        <div class="card"><label class="fld"><span class="grow">{t("calNotifyChanges")}</span><input class="sw" type="checkbox" role="switch" checked={c.notifyChanges} onchange={(e) => store.setCalendarPersonal(c!, { notify_changes: e.currentTarget.checked })} /></label></div>
        <p class="hint">{t("calNotifyHint")}</p>
      {/if}
      {#if owner && mine.length > 1}
        <div class="card"><button class="fld danger" onclick={deleteCal}><Icon name="trash" size={15} />{t("calDeleteDots").replace("…", "")}</button></div>
      {:else if !owner}
        <div class="card"><button class="fld danger" onclick={leave}><Icon name="leave" size={15} />{t("calLeave")}</button></div>
      {/if}

    {:else if tab === "sharing"}
      <p class="gl">{t("members")}</p>
      <div class="card">
        {#if members === null}<p class="fld">…</p>{/if}
        {#each members ?? [] as m (m.user_id)}
          <div class="fld">
            <span class="av sm" style:--c={m.role === "owner" ? "var(--accent)" : "#c2305f"} aria-hidden="true">{m.display_name.trim().charAt(0).toUpperCase()}</span>
            <span class="grow">{m.display_name}{#if m.user_id === store.me?.id}{" "}({t("you")}){/if}</span>
            {#if m.role === "owner"}<span class="rl">{t("owner")}</span>
            {:else if owner}
              <select value={m.role} aria-label={`${t("calRole")}: ${m.display_name}`} onchange={(e) => void setRole(m, e.currentTarget.value as CalRole)}>
                {#each ROLES as r (r)}<option value={r}>{t(ROLE_LABEL[r])}</option>{/each}
              </select>
              <button class="ic" aria-label={`${t("remove")}: ${m.display_name}`} onclick={() => void remove(m)}><Icon name="close" size={15} /></button>
            {:else}<span class="rl">{t(ROLE_LABEL[m.role])}</span>{/if}
          </div>
        {/each}
        {#if owner}
          <div class="fld"><Icon name="search" size={15} />
            <input class="srch" type="search" bind:value={q} placeholder={t("findUsers")} aria-label={t("findUsers")} maxlength="100" />
            <select bind:value={role} aria-label={t("calRole")}>{#each ROLES as r (r)}<option value={r}>{t(ROLE_LABEL[r])}</option>{/each}</select></div>
          {#each found ?? [] as u (u.id)}
            <div class="fld"><span class="av sm" style:--c="#3f7d45" aria-hidden="true">{u.display_name.trim().charAt(0).toUpperCase()}</span><span class="grow">{u.display_name}</span>
              <button class="btn sm primary" onclick={() => void invite(u.id)}>{t("invite")}</button></div>
          {/each}
        {/if}
      </div>
      {#if found && !found.length}<p class="hint">{t("noUsers")}</p>{/if}
      {#if owner}<p class="hint">{t("calRolesHint")}</p>{/if}

      {#if owner && feed?.available}
        <p class="gl">{t("calIcsLink")}</p>
        <div class="card">
          {#if fresh}<div class="fld"><code>{fresh.url}</code></div>{/if}
          {#if feed.enabled}
            <label class="fld"><span class="l">{t("calIcsDetail")}</span>
              <select value={feed.detail ?? "full"} onchange={(e) => void setDetail(e.currentTarget.value as "full" | "busy")}>
                <option value="full">{t("calIcsFull")}</option><option value="busy">{t("calIcsBusy")}</option>
              </select></label>
          {:else}
            <button class="fld link" onclick={() => void issue("full")}><Icon name="link" size={15} />{t("calIcsCreate")}</button>
          {/if}
        </div>
        {#if fresh}
          <p class="hint">{t("calIcsOnce")}</p>
          <div class="row">
            <button class="btn primary" onclick={() => void copy()}><span class="copy-label" class:swapping><Icon name={copied ? "check" : "copy"} size={16} />{copied ? t("adm_copied") : t("copy")}</span></button>
            <a class="btn" href={fresh.webcal_url}>{t("calIcsSubscribe")}</a>
          </div>
        {/if}
        {#if feed.enabled}
          <p class="hint">{t("calIcsFetched", when(feed.fetched_at))}</p>
          {#if asking === "replace"}
            <div class="card ask" role="alertdialog" aria-labelledby="ics-q">
              <p id="ics-q">{t("calIcsReplaceQ")}</p>
              <div class="row"><button class="btn" onclick={() => (asking = null)}>{t("cancel")}</button><button class="btn primary" onclick={() => void issue(feed?.detail ?? "full")}>{t("calIcsReplace")}</button></div>
            </div>
          {:else}
            <div class="row"><button class="btn" onclick={() => (asking = "replace")}>{t("calIcsReplace")}</button><button class="btn" onclick={() => void stop()}>{t("calIcsStop")}</button></div>
          {/if}
        {:else}
          <p class="hint">{t("calIcsHint")}</p>
        {/if}
      {/if}

    {:else if tab === "source"}
      {#if c.kind === "holidays"}
        <p class="hint">{t("calHolidaysSource")}</p>
      {:else if c.kind === "subscription"}
        {#if sub?.url}<div class="card"><div class="fld"><code>{sub.url}</code></div></div>{/if}
        <p class="hint">{t("calSubSource")}</p>
        <div class="card">
          {#if owner && sub}
            <label class="fld"><span class="l">{t("calRefreshShort")}</span>
              <select value={sub.refresh_min} onchange={(e) => void setRefresh(+e.currentTarget.value)}>
                {#each INTERVALS.filter((m) => m >= sub!.refresh_min_min || m === sub!.refresh_min) as m (m)}<option value={m}>{t(m < 60 ? "calEveryMin" : m < 1440 ? "calEveryHours" : "calEveryDay", String(m < 60 ? m : m / 60))}</option>{/each}
              </select></label>
          {/if}
          {#if owner}<button class="fld link" disabled={srcBusy} onclick={() => void refreshNow()}><Icon name="refresh" size={15} />{t("calRefreshNow")}</button>{/if}
        </div>
        <p class="hint">{t("calLastSync", when(sub?.fetched_at ?? c.syncedAt))}</p>
      {:else if c.kind === "caldav"}
        <div class="card">
          {#if dav}<div class="fld"><span class="grow">{t("calCaldavSource", dav.host)}</span></div>{/if}
          <div class="fld"><span class="grow">{t("calLastSync", when(dav?.synced_at ?? c.syncedAt))}</span></div>
          {#if dav?.pending}<div class="fld"><Icon name="upload" size={14} />{t("calPending", String(dav.pending))}</div>{/if}
          {#if owner || c.role === "write"}<button class="fld link" disabled={srcBusy} onclick={() => void refreshNow()}><Icon name="refresh" size={15} />{t("calSyncNow")}</button>{/if}
        </div>
        {#if dav?.account_id && (owner || c.role === "write")}<div class="card"><button class="fld danger" onclick={disconnect}><Icon name="close" size={15} />{t("calCaldavDisconnect")}</button></div>{/if}
      {/if}
      {#if c.syncError}<p class="err" role="alert"><Icon name="alert" size={14} />{errText(c.syncError)}</p>{/if}
      {#if c.kind === "caldav" && c.syncError === "auth" && dav?.account_id}
        <form class="pw" onsubmit={savePassword}>
          <div class="card"><label class="fld"><span class="l">{t("calCaldavNewPw")}</span><input type="password" bind:value={newPw} required maxlength="1000" autocomplete="current-password" /></label></div>
          <div class="row"><button class="btn primary" disabled={srcBusy || !newPw}>{t("save")}</button></div>
          {#if pwErr}<p class="err" role="alert">{pwErr}</p>{/if}
        </form>
      {/if}
    {/if}

    <div class="acts"><button class="btn primary" onclick={close}>{t("calDone")}</button></div>
  </CalWindow>
{/if}

<style>
  .who{display:flex;align-items:center;gap:0.5rem;padding:0.25rem 0.5rem 0.625rem;font-size:0.875rem;min-width:0}
  .who b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .dot{width:0.625rem;height:0.625rem;border-radius:50%;flex:none}
  .rl{font-size:0.75rem;color:var(--muted)}
  .ic{width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:7px;color:var(--muted);flex:none}
  .srch{text-align:left!important;min-width:0}
  code{font-size:0.75rem;word-break:break-all;user-select:all;font-family:inherit}
  .row{display:flex;gap:0.5rem;flex-wrap:wrap}
  .row .btn{display:inline-flex;align-items:center;gap:0.375rem;text-decoration:none}
  .ask{padding:0.75rem;display:grid;gap:0.5rem;font-size:0.8125rem}
  .copy-label{display:inline-flex;align-items:center;gap:0.375rem;transition:opacity 200ms ease,filter 200ms ease}
  .copy-label.swapping{opacity:.6;filter:blur(2px)}
  @media (prefers-reduced-motion:reduce){.copy-label{transition:opacity 200ms ease}.copy-label.swapping{filter:none}}
  @media (pointer:coarse){.ic{width:2.75rem;height:2.75rem}}
</style>
