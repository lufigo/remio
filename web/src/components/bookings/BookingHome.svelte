<script lang="ts">
  import { bk, durationText, linkOf, type Booking, type BookingType } from "../../lib/bookings.svelte";
  import { localDate } from "../../lib/calendar";
  import { fmtDayLong, fmtRange } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  /** Booking pages (WebRezTypy): requests waiting, invitations to host, the meeting types and upcoming bookings. */
  const mine = $derived(bk.types.filter((x) => x.mine));
  const hosting = $derived(bk.types.filter((x) => !x.mine && x.hosts.some((h) => h.user_id === store.me?.id && h.status === "accepted")));
  const writable = $derived(store.calendars.filter((c) => c.kind === "local" && (c.role === "owner" || c.role === "write")));
  let hostCal = $state<Record<string, string>>({});

  const when = (b: Booking) => `${fmtDayLong(localDate(Date.parse(b.start)))}, ${fmtRange(Date.parse(b.start), Date.parse(b.end))}`;
  const initial = (n: string) => n.trim().charAt(0).toUpperCase() || "?";
  const COLORS = ["#0071e3", "#0e7c86", "#8e3fc8", "#c46f00", "#c0204a", "#1b8a3d"];
  const colorOf = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]!;

  function meta(x: BookingType) {
    const cal = x.calendar_id ? store.calMap.get(x.calendar_id)?.name : null;
    const parts = [cal, x.hours ? t("bk_ownHours") : t("bk_workHours")];
    if (x.buffer_min) parts.push(t("bk_bufferN", String(x.buffer_min)));
    if (x.max_per_day) parts.push(t("bk_maxN", String(x.max_per_day)));
    if (x.hosts_mode === "collective") parts.splice(0, parts.length, t("bk_collectiveHint"));
    if (x.hosts_mode === "round_robin") parts.splice(0, parts.length, t("bk_rrHint"));
    return parts.filter(Boolean).join(" · ");
  }
  async function copy(url: string) {
    try { await navigator.clipboard.writeText(url); store.flash(t("bk_copied")); } catch { store.flash(url); }
  }
  function replace(x: BookingType) { if (confirm(t("bk_replaceQ"))) void bk.newCode(x.id); }
  function cancel(b: Booking) { if (confirm(t("bk_cancelQ", b.guest_name))) void bk.decide(b.id, "cancel"); }
</script>

<div class="ktb">
  <div class="ktt"><h1>{t("bk_title")}</h1><span>{t("bk_sub")}</span></div>
  <button class="btn" onclick={() => store.go({ kind: "bookings", page: "free", id: null })}><Icon name="clock" size={16} /> {t("bk_freeTitle")}</button>
  <button class="btn primary new" disabled={!writable.length} onclick={() => store.go({ kind: "bookings", page: "type", id: "new" })}><Icon name="plus" size={16} /> {t("bk_newType")}</button>
</div>

{#if bk.available === false}<p class="warn" role="status"><Icon name="alert" size={16} />{t("bk_unavailable")}</p>{/if}

{#if bk.pending.length || bk.invites.length}
  <div class="pend">
    {#each bk.pending as b (b.id)}
      <div class="card wait">
        <div class="ph"><Icon name="clock" size={18} />{t("bk_waiting")}<span class="tag wait">{t("bk_blocked")}</span></div>
        <div>{b.guest_name} · {b.type_title} · {when(b)}</div>
        <div class="acts"><button class="btn sm primary" onclick={() => store.go({ kind: "bookings", page: "request", id: b.id })}>{t("bk_showRequest")}</button></div>
      </div>
    {/each}
    {#each bk.invites as x (x.id)}
      <div class="card">
        <div class="ph"><Icon name="group" size={18} />{t("bk_hostInvite", x.owner_name)}</div>
        <div>{t("bk_hostInviteHint", x.title)}</div>
        <label class="inl">{t("bk_hostCal")}
          <select value={hostCal[x.id] ?? writable[0]?.id ?? ""} onchange={(e) => (hostCal[x.id] = e.currentTarget.value)}>
            {#each writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
          </select></label>
        <div class="acts">
          <button class="btn sm primary" disabled={!writable.length} onclick={() => void bk.answer(x.id, true, hostCal[x.id] ?? writable[0]?.id)}>{t("bk_agree")}</button>
          <button class="btn sm" onclick={() => void bk.answer(x.id, false)}>{t("bk_refuse")}</button>
        </div>
      </div>
    {/each}
  </div>
{/if}

<h2 class="sec">{t("bk_types")}</h2>
{#if !mine.length && !hosting.length}
  <p class="empty">{t("bk_noTypes")}</p>
{:else}
  <div class="cards">
    {#each [...mine, ...hosting] as x (x.id)}
      <div class="card">
        <div class="t1"><span class="nm">{x.title}</span><span class="dur">{durationText(x.duration_min)}</span>
          <span class="hosts">
            <span class="av sm" style:--c={colorOf(x.owner_id)} title={x.owner_name}>{initial(x.owner_name)}</span>
            {#each x.hosts.filter((h) => h.status === "accepted") as h (h.user_id)}<span class="av sm" style:--c={colorOf(h.user_id)} title={h.name}>{initial(h.name)}</span>{/each}
          </span></div>
        <div class="tags">
          {#if x.approval}<span class="tag wait">{t("bk_youApprove")}</span>{/if}
          {#if x.hosts_mode === "collective"}<span class="tag"><Icon name="group" size={12} />{t("bk_collective")}</span>{/if}
          {#if x.hosts_mode === "round_robin"}<span class="tag"><Icon name="repeat" size={12} />{t("bk_roundRobin")}</span>{/if}
          {#if !x.enabled}<span class="tag off">{t("bk_off")}</span>{:else if !x.usable}<span class="tag off">{t("bk_notUsable")}</span>{/if}
          {#if x.mine && x.hosts_mode !== "solo" && x.hosts.some((h) => h.status === "pending")}<span class="tag wait">{t("bk_hostsWaiting", String(x.hosts.filter((h) => h.status === "pending").length))}</span>{/if}
          {#if !x.mine}<span class="tag">{t("bk_hostOf", x.owner_name)}</span>{/if}
        </div>
        <div class="meta">{meta(x)}</div>
        <div class="link"><Icon name="link" size={14} /><code>{linkOf(x.url).replace(/^https?:\/\//, "")}</code>
          <button class="btn sm" onclick={() => void copy(linkOf(x.url))}><Icon name="copy" size={14} /> {t("bk_copy")}</button></div>
        <div class="acts">
          {#if x.mine}
            <button class="btn sm" onclick={() => store.go({ kind: "bookings", page: "type", id: x.id })}>{t("calEdit")}</button>
            <button class="btn sm" onclick={() => replace(x)}>{t("bk_replace")}</button>
          {:else}
            <button class="btn sm" onclick={() => { if (confirm(t("bk_leaveQ", x.title))) void bk.answer(x.id, false); }}>{t("bk_leave")}</button>
          {/if}
        </div>
      </div>
    {/each}
  </div>
{/if}

<h2 class="sec">{t("bk_upcoming")}</h2>
{#if bk.upcoming.length}
  <div class="grp list">
    {#each bk.upcoming as b (b.id)}
      <div class="fld">
        <span class="av sm" style:--c={colorOf(b.guest_email)} aria-hidden="true">{initial(b.guest_name)}</span>
        <button class="l open" onclick={() => store.go({ kind: "bookings", page: "request", id: b.id })}>
          <span class="nm1">{b.guest_name} · {b.type_title}</span>
          <small>{when(b)}{#if b.status === "cancelled"} · {t("bk_cancelled")}{/if}</small></button>
        {#if b.status === "confirmed"}<button class="btn sm" onclick={() => cancel(b)}>{t("bk_cancel")}</button>{/if}
      </div>
    {/each}
  </div>
{:else}<p class="empty">{t("bk_noUpcoming")}</p>{/if}

<style>
  .new{display:inline-flex;align-items:center;gap:0.375rem}
  .ktb .btn{display:inline-flex;align-items:center;gap:0.375rem}
  .warn{display:flex;gap:0.5rem;align-items:center;background:color-mix(in srgb,#c46f00 12%,var(--bg));border-radius:12px;padding:0.625rem 0.875rem;margin:0 0 0.5rem;max-width:68rem;font-size:0.875rem}
  .pend{display:grid;grid-template-columns:repeat(auto-fill,minmax(20rem,1fr));gap:0.875rem;max-width:68rem}
  .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(20rem,1fr));gap:0.875rem;max-width:68rem}
  .card{display:flex;flex-direction:column;gap:0.5rem;border:1px solid var(--line);border-radius:14px;padding:0.875rem 1rem;background:var(--bg);font-size:0.875rem;min-width:0}
  .card.wait{border-color:color-mix(in srgb,#c46f00 45%,var(--line));background:color-mix(in srgb,#c46f00 6%,var(--bg))}
  .ph{display:flex;align-items:center;gap:0.5rem;font-weight:700;font-size:0.9375rem}
  .ph .tag{margin-left:auto}
  .t1{display:flex;align-items:baseline;gap:0.5rem;font-weight:700;font-size:1rem}
  .t1 .nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .dur{color:var(--muted);font-weight:500;font-size:0.875rem}
  .t1 .hosts{margin-left:auto;align-self:center}
  .tags{display:flex;gap:0.375rem;flex-wrap:wrap}
  .meta{color:var(--muted)}
  .link{display:flex;align-items:center;gap:0.5rem;background:var(--fill);border-radius:10px;padding:0.375rem 0.375rem 0.375rem 0.625rem;color:var(--muted)}
  .link code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink);font-size:0.8125rem}
  .link .btn{background:var(--bg);display:inline-flex;align-items:center;gap:0.25rem}
  .inl{display:flex;align-items:center;gap:0.5rem;color:var(--muted)}
  .list{max-width:68rem}
  .nm1{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .open{text-align:left;color:inherit;font:inherit}
  @media (hover:hover) and (pointer:fine){.open:hover .nm1{color:var(--accent)}}
  .empty{color:var(--muted);font-size:0.875rem;margin:0 0.25rem}
</style>
