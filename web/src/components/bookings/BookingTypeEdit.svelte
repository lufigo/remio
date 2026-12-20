<script lang="ts">
  import { bk, durationText, linkOf, type HostsMode, type LocationKind, type TypeInput } from "../../lib/bookings.svelte";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  /** A meeting type (WebRezTyp, D-108). A new one or one of the user's own; others are not editable here. */
  let { id }: { id: string | null } = $props();
  const existing = $derived(id && id !== "new" ? bk.types.find((x) => x.id === id && x.mine) ?? null : null);
  const writable = $derived(store.calendars.filter((c) => c.kind === "local" && (c.role === "owner" || c.role === "write")));

  const blank = (): TypeInput => ({
    title: "", description: "", duration_min: 30, calendar_id: store.defaultCalendar?.id ?? writable[0]?.id ?? "", location_kind: "video", location: null,
    hosts_mode: "solo", hosts: [], hours: null, buffer_min: 0, notice_min: 240, horizon_days: 60, max_per_day: null,
    approval: false, guest_changes: true, change_notice_min: 1440, questions: [], enabled: true,
  });
  const fromType = (): TypeInput => {
    const x = existing!;
    return {
      title: x.title, description: x.description, duration_min: x.duration_min, calendar_id: x.calendar_id ?? "", location_kind: x.location_kind, location: x.location,
      hosts_mode: x.hosts_mode, hosts: x.hosts.map((h) => h.user_id), hours: x.hours, buffer_min: x.buffer_min, notice_min: x.notice_min, horizon_days: x.horizon_days,
      max_per_day: x.max_per_day, approval: x.approval, guest_changes: x.guest_changes, change_notice_min: x.change_notice_min,
      questions: x.questions.map((q) => ({ ...q })), enabled: x.enabled,
    };
  };
  // svelte-ignore state_referenced_locally
  let f = $state<TypeInput>(existing ? fromType() : blank());
  // names of hosts picked here, beside the ones the server knows
  // svelte-ignore state_referenced_locally
  let names = $state<Record<string, string>>(Object.fromEntries((existing?.hosts ?? []).map((h) => [h.user_id, h.name])));
  let saving = $state(false);

  const DURATIONS = [15, 20, 30, 45, 60, 90, 120];
  const BUFFERS = [0, 5, 10, 15, 30, 60];
  const NOTICE = [0, 60, 240, 720, 1440, 2880, 10080];
  const HORIZON = [7, 14, 30, 60, 90, 180, 365];
  const CHANGE = [0, 60, 240, 1440, 2880];
  const noticeText = (m: number) => (m === 0 ? t("bk_anytime") : m < 1440 ? t("bk_hoursBefore", String(m / 60)) : t("bk_daysBefore", String(m / 1440)));
  const withCur = (list: number[], cur: number) => (list.includes(cur) ? list : [...list, cur].sort((a, b) => a - b));

  // hosts from remio (D-108): they agree on their own before their calendar is used
  let q = $state("");
  let found = $state<{ id: string; display_name: string }[]>([]);
  $effect(() => {
    const v = q.trim();
    if (v.length < 2) { found = []; return; }
    const h = setTimeout(async () => {
      try { const r = await store.searchUsers(v); if (v === q.trim()) found = r.filter((u) => u.id !== store.me?.id && !f.hosts.includes(u.id)); } catch { found = []; }
    }, 250);
    return () => clearTimeout(h);
  });
  const statusOf = (uid: string) => existing?.hosts.find((h) => h.user_id === uid)?.status ?? "new";

  const valid = $derived(!!f.title.trim() && !!f.calendar_id && f.questions.every((x) => x.label.trim()) && (f.location_kind !== "video" || !f.location || /^https:\/\//i.test(f.location)));
  async function save() {
    if (!valid || saving) return;
    saving = true;
    const body: TypeInput = { ...f, title: f.title.trim(), description: f.description.trim(), location: f.location?.trim() || null,
      hosts: f.hosts_mode === "solo" ? [] : f.hosts, questions: f.questions.map((x) => ({ ...x, label: x.label.trim() })) };
    const r = existing ? await bk.patchType(existing.id, body) : await bk.createType(body);
    saving = false;
    if (r) { store.flash(t("bk_saved")); store.go({ kind: "bookings", page: "home", id: null }); }
  }
  async function remove() {
    if (existing && confirm(t("bk_deleteQ", existing.title)) && (await bk.deleteType(existing.id))) store.go({ kind: "bookings", page: "home", id: null });
  }
  async function copy(url: string) { try { await navigator.clipboard.writeText(url); store.flash(t("bk_copied")); } catch { store.flash(url); } }
  const MODES: HostsMode[] = ["solo", "collective", "round_robin"];
  const MODE_LABEL = { solo: "bk_solo", collective: "bk_collective", round_robin: "bk_roundRobin" } as const;
  const LOCS: LocationKind[] = ["video", "place", "phone", "none"];
</script>

<button class="kback" onclick={() => store.go({ kind: "bookings", page: "home", id: null })}><Icon name="chevleft" size={16} />{t("bk_title")}</button>
<div class="ktb">
  <div class="ktt"><h1>{existing ? existing.title : t("bk_newType")}</h1><span>{t("bk_typeSub")}</span></div>
  <button class="btn" onclick={() => store.go({ kind: "bookings", page: "home", id: null })}>{t("cancel")}</button>
  <button class="btn primary" disabled={!valid || saving} onclick={() => void save()}>{existing ? t("save") : t("create")}</button>
</div>

{#if id && id !== "new" && !existing}
  <p class="note">{t("bk_typeGone")}</p>
{:else}
<form class="cols" onsubmit={(e) => { e.preventDefault(); void save(); }}>
  <div>
    <div class="gl">{t("bk_basics")}</div>
    <div class="grp">
      <label class="fld"><span class="l">{t("title")}</span><input class="txt" bind:value={f.title} maxlength="200" required placeholder={t("bk_titlePh")} /></label>
      <label class="fld"><span class="l">{t("bk_duration")}</span>
        <select bind:value={f.duration_min}>{#each withCur(DURATIONS, f.duration_min) as m (m)}<option value={m}>{durationText(m)}</option>{/each}</select></label>
      <label class="fld"><span class="l">{t("calCalendar")}</span>
        <select bind:value={f.calendar_id}>{#each writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
      <label class="fld"><span class="l">{t("calWhere")}</span>
        <select bind:value={f.location_kind}>{#each LOCS as l (l)}<option value={l}>{t(`bk_loc_${l}`)}</option>{/each}</select></label>
      {#if f.location_kind !== "none"}
        <label class="fld"><span class="l">{f.location_kind === "video" ? t("bk_videoLink") : f.location_kind === "phone" ? t("bk_phone") : t("calLocation")}
          {#if f.location_kind === "video"}<small>{t("bk_videoHint")}</small>{/if}</span>
          <input class="txt" value={f.location ?? ""} maxlength="500" type={f.location_kind === "video" ? "url" : f.location_kind === "phone" ? "tel" : "text"}
            placeholder={f.location_kind === "video" ? "https://…" : f.location_kind === "phone" ? "+420 …" : t("bk_placePh")} oninput={(e) => (f.location = e.currentTarget.value)} /></label>
      {/if}
      <label class="fld col"><span class="l">{t("bk_description")}</span><textarea rows="3" bind:value={f.description} maxlength="2000" placeholder={t("bk_descriptionPh")}></textarea></label>
    </div>

    <div class="gl">{t("bk_hosts")}</div>
    <div class="grp">
      <div class="fld"><div class="kseg" role="radiogroup" aria-label={t("bk_hosts")}>
        {#each MODES as m (m)}<button type="button" role="radio" aria-checked={f.hosts_mode === m} class:on={f.hosts_mode === m} onclick={() => (f.hosts_mode = m)}>{t(MODE_LABEL[m])}</button>{/each}
      </div></div>
      {#if f.hosts_mode !== "solo"}
        {#each f.hosts as h (h)}
          <div class="fld"><span class="l">{names[h] ?? h}<small>{t(`bk_host_${statusOf(h)}`)}</small></span>
            <button type="button" class="x" aria-label={`${t("remove")}: ${names[h] ?? ""}`} onclick={() => (f.hosts = f.hosts.filter((x) => x !== h))}><Icon name="close" size={16} /></button></div>
        {/each}
        <label class="fld"><Icon name="search" size={16} /><input class="txt" type="search" bind:value={q} placeholder={t("bk_addHost")} aria-label={t("bk_addHost")} maxlength="100" /></label>
        {#each found as u (u.id)}
          <div class="fld"><span class="l">{u.display_name}</span>
            <button type="button" class="btn sm primary" onclick={() => { f.hosts = [...f.hosts, u.id]; names[u.id] = u.display_name; q = ""; }}>{t("bk_add")}</button></div>
        {/each}
      {/if}
    </div>
    <p class="note">{t("bk_hostsHint")}</p>

    <div class="gl">{t("bk_questions")}</div>
    <div class="grp">
      <div class="fld"><span class="l">{t("bk_nameEmail")}</span><span class="v">{t("bk_always")}</span></div>
      {#each f.questions as x, i (x.id ?? i)}
        <div class="fld q">
          <input class="txt" bind:value={x.label} maxlength="200" placeholder={t("bk_questionPh")} aria-label={t("bk_question")} />
          <label class="chk"><input type="checkbox" bind:checked={x.required} />{t("bk_required")}</label>
          <label class="chk"><input type="checkbox" bind:checked={x.long} />{t("bk_long")}</label>
          <button type="button" class="x" aria-label={`${t("remove")}: ${x.label}`} onclick={() => (f.questions = f.questions.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>
        </div>
      {/each}
      {#if f.questions.length < 10}
        <button type="button" class="fld add" onclick={() => (f.questions = [...f.questions, { label: "", required: false, long: false }])}><Icon name="plus" size={16} />{t("bk_addQuestion")}</button>
      {/if}
    </div>
  </div>

  <div>
    <div class="gl">{t("bk_availability")}</div>
    <div class="grp">
      <!-- own hours of a type come from the apps; here the type follows the working hours of free time, or keeps its own -->
      {#if f.hours}
        <label class="fld"><span class="l">{t("bk_when")}</span>
          <select value="own" onchange={(e) => { if (e.currentTarget.value === "work") f.hours = null; }}>
            <option value="work">{t("bk_workHours")}</option><option value="own">{t("bk_ownHours")}</option>
          </select></label>
      {:else}
        <button type="button" class="fld" onclick={() => store.go({ kind: "bookings", page: "free", id: null })}><span class="l">{t("bk_when")}<small>{t("bk_whenHint")}</small></span>
          <span class="v">{t("bk_workHours")}<Icon name="chev" size={16} /></span></button>
      {/if}
      <label class="fld"><span class="l">{t("bk_buffer")}</span>
        <select bind:value={f.buffer_min}>{#each withCur(BUFFERS, f.buffer_min) as m (m)}<option value={m}>{m ? durationText(m) : t("calNone")}</option>{/each}</select></label>
      <label class="fld"><span class="l">{t("bk_notice")}</span>
        <select bind:value={f.notice_min}>{#each withCur(NOTICE, f.notice_min) as m (m)}<option value={m}>{noticeText(m)}</option>{/each}</select></label>
      <label class="fld"><span class="l">{t("bk_horizon")}</span>
        <select bind:value={f.horizon_days}>{#each withCur(HORIZON, f.horizon_days) as d (d)}<option value={d}>{t("bk_daysAhead", String(d))}</option>{/each}</select></label>
      <label class="fld"><span class="l">{t("bk_maxPerDay")}</span>
        <select value={f.max_per_day ?? 0} onchange={(e) => (f.max_per_day = +e.currentTarget.value || null)}>
          <option value={0}>{t("bk_unlimited")}</option>{#each [1, 2, 3, 4, 5, 6, 8, 10] as n (n)}<option value={n}>{n}</option>{/each}
        </select></label>
    </div>

    <div class="gl">{t("bk_confirm")}</div>
    <div class="grp">
      <label class="fld"><span class="l">{t("bk_approval")}<small>{t("bk_approvalHint")}</small></span><input class="sw" type="checkbox" role="switch" bind:checked={f.approval} /></label>
      <label class="fld"><span class="l">{t("bk_guestChanges")}</span><input class="sw" type="checkbox" role="switch" bind:checked={f.guest_changes} /></label>
      {#if f.guest_changes}
        <label class="fld"><span class="l">{t("bk_changeUntil")}</span>
          <select bind:value={f.change_notice_min}>{#each withCur(CHANGE, f.change_notice_min) as m (m)}<option value={m}>{noticeText(m)}</option>{/each}</select></label>
      {/if}
    </div>

    <div class="gl">{t("bk_link")}</div>
    <div class="grp">
      {#if existing}
        <div class="fld"><div class="link"><Icon name="link" size={14} /><code>{linkOf(existing.url).replace(/^https?:\/\//, "")}</code>
          <button type="button" class="btn sm" onclick={() => void copy(linkOf(existing!.url))}><Icon name="copy" size={14} /> {t("bk_copy")}</button></div></div>
      {/if}
      <label class="fld"><span class="l">{t("bk_pageOn")}</span><input class="sw" type="checkbox" role="switch" bind:checked={f.enabled} /></label>
      {#if existing}
        <button type="button" class="fld add" onclick={() => { if (confirm(t("bk_replaceQ"))) void bk.newCode(existing!.id); }}><Icon name="refresh" size={16} />{t("bk_replace")}</button>
      {/if}
    </div>
    <p class="note">{existing ? t("bk_replaceHint") : t("bk_linkLater")}</p>
    {#if existing}<button type="button" class="btn danger del" onclick={() => void remove()}>{t("bk_delete")}</button>{/if}
  </div>
</form>
{/if}

<style>
  .txt{flex:1;min-width:0;border:0;background:transparent;padding:0.25rem 0;text-align:right}
  .fld.col{flex-direction:column;align-items:stretch;text-align:left}
  textarea{width:100%;border:1px solid var(--line);border-radius:10px;padding:0.5rem;background:transparent;resize:vertical}
  select{max-width:14rem}
  .kseg{display:flex;padding:2px;border-radius:10px;background:var(--fill);font-size:0.8125rem;font-weight:600;flex:1}
  .kseg button{flex:1;padding:0.375rem 0.5rem;border-radius:8px;color:var(--muted);transition:background-color 140ms ease,color 140ms ease}
  .kseg button.on{background:var(--bg);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
  .q .txt{text-align:left}
  .chk{display:flex;align-items:center;gap:0.25rem;font-size:0.8125rem;color:var(--muted);white-space:nowrap}
  .x{width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:7px;color:var(--muted);flex:none}
  button.fld{width:100%;text-align:left}
  .add{color:var(--accent);font-weight:600}
  .link{display:flex;align-items:center;gap:0.5rem;flex:1;min-width:0;color:var(--muted)}
  .link code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink);font-size:0.8125rem}
  .link .btn{display:inline-flex;align-items:center;gap:0.25rem}
  .del{margin:1.25rem 0.25rem 0}
</style>
