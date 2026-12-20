<script lang="ts">
  import { t } from "../../lib/i18n.svelte";
  import { store, type CalDavState, type CalMember, type CalRole, type IcsFeed, type Subscription } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import { ALLDAY_CHOICES, alarmText, TIMED_CHOICES } from "./alarms";

  /** Sharing and settings of one calendar (WebKalSdileni): members and roles for the owner, personal settings for everyone, the ICS link (D-091 to D-093). */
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

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && !asking && store.calShareId) store.calShareId = null; }} />
{#if c}
  <aside class="detail" aria-label={`${owner ? t("calShareSettings") : t("calSettings")}: ${c.name}`} style:--cc={c.color}>
    <div class="top">
      <span class="dot" aria-hidden="true"></span><h2>{c.name}</h2>
      <button class="x" aria-label={t("close")} onclick={() => (store.calShareId = null)}><Icon name="close" size={18} /></button>
    </div>

    {#if c.kind !== "local"}
      <section>
        <h3>{t("calSource")}</h3>
        {#if c.kind === "holidays"}
          <p class="hint">{t("calHolidaysSource")}</p>
        {:else if c.kind === "subscription"}
          {#if sub?.url}<div class="url"><code>{sub.url}</code></div>{/if}
          <p class="hint">{t("calSubSource")}</p>
          {#if owner && sub}
            <label class="fld"><span>{t("calRefreshEvery")}</span>
              <select value={sub.refresh_min} onchange={(e) => void setRefresh(+e.currentTarget.value)}>
                {#each INTERVALS.filter((m) => m >= sub!.refresh_min_min || m === sub!.refresh_min) as m (m)}<option value={m}>{t(m < 60 ? "calEveryMin" : m < 1440 ? "calEveryHours" : "calEveryDay", String(m < 60 ? m : m / 60))}</option>{/each}
              </select></label>
          {/if}
          <p class="hint">{t("calLastSync", when(sub?.fetched_at ?? c.syncedAt))}</p>
        {:else if c.kind === "caldav"}
          {#if dav}<p class="hint">{t("calCaldavSource", dav.host)}</p>{/if}
          <p class="hint">{t("calLastSync", when(dav?.synced_at ?? c.syncedAt))}</p>
          {#if dav?.pending}<p class="pend"><Icon name="upload" size={14} />{t("calPending", String(dav.pending))}</p>{/if}
        {/if}
        {#if c.syncError}<p class="err" role="alert"><Icon name="alert" size={14} />{errText(c.syncError)}</p>{/if}
        {#if c.kind === "caldav" && c.syncError === "auth" && dav?.account_id}
          <form class="pw" onsubmit={savePassword}>
            <input type="password" bind:value={newPw} required maxlength="1000" autocomplete="current-password" placeholder={t("calCaldavNewPw")} aria-label={t("calCaldavNewPw")} />
            <button class="btn primary" disabled={srcBusy || !newPw}>{t("save")}</button>
          </form>
          {#if pwErr}<p class="err" role="alert">{pwErr}</p>{/if}
        {/if}
        {#if c.kind !== "holidays" && (owner || (c.kind === "caldav" && c.role === "write"))}
          <div class="acts">
            <button class="btn" disabled={srcBusy} onclick={() => void refreshNow()}><Icon name="refresh" size={16} />{c.kind === "caldav" ? t("calSyncNow") : t("calRefreshNow")}</button>
            {#if c.kind === "caldav" && dav?.account_id}<button class="btn" onclick={disconnect}>{t("calCaldavDisconnect")}</button>{/if}
          </div>
        {/if}
      </section>
    {/if}

    <section>
      <h3>{t("members")}</h3>
      {#if members === null}<p class="hint">…</p>{/if}
      {#each members ?? [] as m (m.user_id)}
        <div class="mem">
          <span class="av" style:--c={m.role === "owner" ? "var(--accent)" : "#c2305f"} aria-hidden="true">{m.display_name.trim().charAt(0).toUpperCase()}</span>
          <span class="nm">{m.display_name}{#if m.user_id === store.me?.id}{" "}({t("you")}){/if}</span>
          {#if m.role === "owner"}<span class="rl">{t("owner")}</span>
          {:else if owner}
            <select value={m.role} aria-label={`${t("calRole")}: ${m.display_name}`} onchange={(e) => void setRole(m, e.currentTarget.value as CalRole)}>
              {#each ROLES as r (r)}<option value={r}>{t(ROLE_LABEL[r])}</option>{/each}
            </select>
            <button class="x" aria-label={`${t("remove")}: ${m.display_name}`} onclick={() => void remove(m)}><Icon name="close" size={16} /></button>
          {:else}<span class="rl">{t(ROLE_LABEL[m.role])}</span>{/if}
        </div>
      {/each}
      {#if owner}
        <div class="inv">
          <label class="srch"><Icon name="search" size={16} />
            <input type="search" bind:value={q} placeholder={t("findUsers")} aria-label={t("findUsers")} maxlength="100" /></label>
          <select bind:value={role} aria-label={t("calRole")}>{#each ROLES as r (r)}<option value={r}>{t(ROLE_LABEL[r])}</option>{/each}</select>
        </div>
        {#if found}
          {#each found as u (u.id)}
            <div class="mem"><span class="av" style:--c="#3f7d45" aria-hidden="true">{u.display_name.trim().charAt(0).toUpperCase()}</span><span class="nm">{u.display_name}</span>
              <button class="btn sm primary" onclick={() => void invite(u.id)}>{t("invite")}</button></div>
          {:else}<p class="hint">{t("noUsers")}</p>{/each}
        {/if}
        <p class="hint">{t("calRolesHint")}</p>
      {:else}
        <button class="btn danger leave" onclick={leave}><Icon name="leave" size={16} />{t("calLeave")}</button>
      {/if}
    </section>

    <section>
      <h3>{t("calMine2")}</h3>
      {#if c.shared}
        <label class="chk"><input type="checkbox" checked={c.notifyChanges} onchange={(e) => store.setCalendarPersonal(c, { notify_changes: e.currentTarget.checked })} />
          <span>{t("calNotifyChanges")}<small>{t("calNotifyHint")}</small></span></label>
      {/if}
      {#if c.role !== "busy"}
        <label class="fld"><span>{t("calDefaultTimed")}</span>
          <select value={first(c.defaultAlarms.timed)} onchange={(e) => setAlarm("timed", e.currentTarget.value)}>
            <option value="none">{t("calNone")}</option>
            {#each TIMED_CHOICES as v (v)}<option value={String(v)}>{alarmText(v, false)}</option>{/each}
          </select></label>
        <label class="fld"><span>{t("calDefaultAllDay")}</span>
          <select value={first(c.defaultAlarms.all_day)} onchange={(e) => setAlarm("all_day", e.currentTarget.value)}>
            <option value="none">{t("calNone")}</option>
            {#each ALLDAY_CHOICES as v (v)}<option value={String(v)}>{alarmText(v, true)}</option>{/each}
          </select></label>
        <p class="hint">{t("calDefaultHint")}</p>
      {/if}
    </section>

    {#if owner && feed?.available}
      <section>
        <h3>{t("calIcsLink")}</h3>
        {#if fresh}
          <p class="hint">{t("calIcsOnce")}</p>
          <div class="url"><code>{fresh.url}</code></div>
          <div class="acts">
            <button class="btn primary" onclick={() => void copy()}><span class="copy-label" class:swapping><Icon name={copied ? "check" : "copy"} size={16} />{copied ? t("adm_copied") : t("copy")}</span></button>
            <a class="btn" href={fresh.webcal_url}>{t("calIcsSubscribe")}</a>
          </div>
        {/if}
        {#if feed.enabled}
          <label class="fld"><span>{t("calIcsDetail")}</span>
            <select value={feed.detail ?? "full"} onchange={(e) => void setDetail(e.currentTarget.value as "full" | "busy")}>
              <option value="full">{t("calIcsFull")}</option><option value="busy">{t("calIcsBusy")}</option>
            </select></label>
          <p class="hint">{t("calIcsFetched", when(feed.fetched_at))}</p>
          {#if asking === "replace"}
            <div class="ask" role="alertdialog" aria-labelledby="ics-q">
              <p id="ics-q">{t("calIcsReplaceQ")}</p>
              <div class="acts"><button class="btn" onclick={() => (asking = null)}>{t("cancel")}</button><button class="btn primary" onclick={() => void issue(feed?.detail ?? "full")}>{t("calIcsReplace")}</button></div>
            </div>
          {:else}
            <div class="acts"><button class="btn" onclick={() => (asking = "replace")}>{t("calIcsReplace")}</button><button class="btn" onclick={() => void stop()}>{t("calIcsStop")}</button></div>
          {/if}
        {:else}
          <p class="hint">{t("calIcsHint")}</p>
          <div class="acts"><button class="btn" onclick={() => void issue("full")}><Icon name="link" size={16} />{t("calIcsCreate")}</button></div>
        {/if}
      </section>
    {/if}
  </aside>
{/if}

<style>
  .detail{border-left:1px solid var(--line);background:var(--side);padding:1rem 1rem 1.75rem;display:flex;flex-direction:column;gap:0.25rem;overflow:auto;min-height:0}
  .detail > :global(*){flex:none}
  .top{display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem}
  .dot{width:0.75rem;height:0.75rem;border-radius:4px;background:var(--cc);flex:none}
  h2{font-size:1.25rem;font-weight:700;letter-spacing:-.02em;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .x{width:2rem;height:2rem;display:grid;place-items:center;border-radius:8px;color:var(--muted);flex:none}
  @media (hover:hover) and (pointer:fine){.x:hover{background:var(--fill)}}
  section{display:grid;grid-template-columns:minmax(0,1fr);gap:0.5rem;padding:0.75rem 0;border-top:1px solid var(--line)}
  h3{font-size:0.75rem;font-weight:600;color:var(--muted)}
  .mem{display:flex;align-items:center;gap:0.625rem;min-height:2.5rem;font-size:0.875rem}
  .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .rl{font-size:0.75rem;color:var(--muted)}
  .mem select{width:auto;max-width:9rem}
  .inv{display:flex;gap:0.5rem;min-width:0}
  .inv > *{min-width:0}
  .srch{flex:1;display:flex;align-items:center;gap:0.375rem;background:var(--bg);border-radius:8px;padding:0 0.5rem;color:var(--muted)}
  .srch input{border:0;background:none;padding:0.5rem 0;flex:1;min-width:0}
  .inv select{width:auto}
  .hint{font-size:0.75rem;color:var(--muted);line-height:1.4}
  .chk{display:flex;gap:0.5rem;align-items:flex-start;font-size:0.875rem}
  .chk input{margin-top:0.2rem;padding:0}
  .chk span{display:grid;gap:0.125rem}
  .chk small{font-size:0.75rem;color:var(--muted)}
  .fld{display:grid;grid-template-columns:8.5rem minmax(0,1fr);align-items:center;gap:0.5rem;font-size:0.8125rem}
  .fld span{color:var(--muted)}
  .url{background:var(--bg);border-radius:8px;padding:0.5rem 0.625rem;font-size:0.75rem;word-break:break-all;user-select:all}
  .acts{display:flex;gap:0.5rem;flex-wrap:wrap}
  .acts .btn,.leave{display:inline-flex;align-items:center;gap:0.375rem;text-decoration:none}
  .leave{width:fit-content}
  .err,.pend{font-size:0.8125rem;display:flex;align-items:center;gap:0.375rem}
  .err{color:var(--red)}
  .pw{display:flex;gap:0.5rem}
  .pw input{flex:1;min-width:0}
  .ask{background:var(--bg);border-radius:10px;padding:0.75rem;display:grid;gap:0.5rem;font-size:0.8125rem}
  .copy-label{display:inline-flex;align-items:center;gap:0.375rem;transition:opacity 200ms ease,filter 200ms ease}
  .copy-label.swapping{opacity:.6;filter:blur(2px)}
  @media (prefers-reduced-motion:reduce){.copy-label{transition:opacity 200ms ease}.copy-label.swapping{filter:none}}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
  @media print{.detail{display:none}}
</style>
