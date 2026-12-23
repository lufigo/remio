<script lang="ts">
  import { bk, durationText, linkOf, type Booking, type BookingType } from "../../lib/bookings.svelte";
  import { localDate } from "../../lib/calendar";
  import { fmtDayLong, fmtRange } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  /** Booking pages (design "Rezervace"): requests waiting, invitations to host, the meeting types, upcoming and past bookings. */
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
  let deciding = $state<string | null>(null);
  async function decide(b: Booking, action: "approve" | "decline" | "propose") {
    if (deciding || (action === "decline" && !confirm(t("bk_declineQ", b.guest_name)))) return;
    deciding = b.id;
    await bk.decide(b.id, action);
    deciding = null;
  }
  let past = $state<Booking[] | null>(null);
  async function togglePast() {
    if (past) { past = null; return; }
    try { past = await bk.past(); } catch (e) { bk.fail(e); }
  }
  const place = (x: BookingType) => (x.location_kind === "none" ? "" : x.location_kind === "place" && x.location ? x.location : t(`bk_loc_${x.location_kind}`).toLocaleLowerCase());
  const placeOf = (b: Booking) => { const x = bk.types.find((q) => q.id === b.type_id); return x ? place(x) : ""; };
  const editing = $derived(store.view.kind === "bookings" && store.view.page === "type" ? store.view.id : null);
</script>

<div class="ktb">
  <h1>{t("bk_title")}</h1>
  <button class="btn primary new" disabled={!writable.length} onclick={() => store.go({ kind: "bookings", page: "type", id: "new" })}><Icon name="plus" size={15} /> {t("bk_newType")}</button>
</div>
<p class="intro">{t("bk_intro")}</p>

{#if bk.available === false}<p class="warn" role="status"><Icon name="alert" size={16} />{t("bk_unavailable")}</p>{/if}

{#each bk.pending as b (b.id)}
  <div class="req">
    <div class="who"><span class="av" style:--c="var(--orange)" aria-hidden="true">{initial(b.guest_name)}</span>
      <button class="open" onclick={() => store.go({ kind: "bookings", page: "request", id: b.id })}>
        <b>{t("bk_waitsName", b.guest_name)}</b><small>{b.type_title} · {when(b)} · {b.guest_email}</small></button></div>
    {#if b.answers[0]?.answer}<p class="quote">„{b.answers[0].answer}“</p>{/if}
    <div class="acts">
      <button class="btn sm primary" disabled={!!deciding} onclick={() => void decide(b, "approve")}>{t("bk_approve")}</button>
      <button class="btn sm" disabled={!!deciding} onclick={() => void decide(b, "propose")}>{t("bk_propose")}</button>
      <button class="btn sm danger" disabled={!!deciding} onclick={() => void decide(b, "decline")}>{t("bk_decline")}</button>
    </div>
  </div>
{/each}
{#each bk.invites as x (x.id)}
  <div class="req">
    <div class="who"><Icon name="group" size={18} /><span class="open"><b>{t("bk_hostInvite", x.owner_name)}</b><small>{t("bk_hostInviteHint", x.title)}</small></span></div>
    <div class="acts">
      <label class="inl">{t("bk_hostCal")}
        <select value={hostCal[x.id] ?? writable[0]?.id ?? ""} onchange={(e) => (hostCal[x.id] = e.currentTarget.value)}>
          {#each writable as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </select></label>
      <button class="btn sm primary" disabled={!writable.length} onclick={() => void bk.answer(x.id, true, hostCal[x.id] ?? writable[0]?.id)}>{t("bk_agree")}</button>
      <button class="btn sm" onclick={() => void bk.answer(x.id, false)}>{t("bk_refuse")}</button>
    </div>
  </div>
{/each}

<h2 class="gl">{t("bk_types")}</h2>
{#if !mine.length && !hosting.length}
  <p class="empty">{t("bk_noTypes")}</p>
{:else}
  <div class="cards">
    {#each [...mine, ...hosting] as x (x.id)}
      {@const cal = x.calendar_id ? store.calMap.get(x.calendar_id)?.color : null}
      <div class="card" class:cur={editing === x.id} style:--cc={cal ?? "var(--accent)"}>
        <div class="t1"><i></i><span class="nm">{x.title}</span>
          {#if x.enabled && x.usable}<span class="tag on">{t("bk_on")}</span>
          {:else}<span class="tag">{x.enabled ? t("bk_notUsable") : t("bk_offTag")}</span>{/if}</div>
        <div class="meta" title={meta(x)}>{[durationText(x.duration_min), place(x)].filter(Boolean).join(" · ")}</div>
        <div class="tags">
          <span class="hosts">
            <span class="av sm" style:--c={colorOf(x.owner_id)} title={x.owner_name}>{initial(x.owner_name)}</span>
            {#each x.hosts.filter((h) => h.status === "accepted") as h (h.user_id)}<span class="av sm" style:--c={colorOf(h.user_id)} title={h.name}>{initial(h.name)}</span>{/each}
          </span>
          {#if x.approval}<span class="tag wait">{t("bk_youApprove")}</span>{/if}
          {#if x.hosts_mode === "collective"}<span class="tag"><Icon name="group" size={12} />{t("bk_collective")}</span>{/if}
          {#if x.hosts_mode === "round_robin"}<span class="tag"><Icon name="repeat" size={12} />{t("bk_roundRobin")}</span>{/if}
          {#if x.mine && x.hosts_mode !== "solo" && x.hosts.some((h) => h.status === "pending")}<span class="tag wait">{t("bk_hostsWaiting", String(x.hosts.filter((h) => h.status === "pending").length))}</span>{/if}
          {#if !x.mine}<span class="tag">{t("bk_hostOf", x.owner_name)}</span>{/if}
        </div>
        <div class="link"><code>{linkOf(x.url).replace(/^https?:\/\//, "")}</code>
          <button class="btn sm" onclick={() => void copy(linkOf(x.url))}><Icon name="copy" size={13} /> {t("bk_copy")}</button>
          {#if x.mine}<button class="btn sm" onclick={() => store.go({ kind: "bookings", page: "type", id: x.id })}>{t("calEdit")}</button>
          {:else}<button class="btn sm" onclick={() => { if (confirm(t("bk_leaveQ", x.title))) void bk.answer(x.id, false); }}>{t("bk_leave")}</button>{/if}
        </div>
      </div>
    {/each}
  </div>
{/if}

{#snippet rows(list: Booking[], live: boolean)}
  <div class="list">
    {#each list as b (b.id)}
      <div class="row">
        <button class="open" onclick={() => store.go({ kind: "bookings", page: "request", id: b.id })}>
          <b>{b.guest_name}</b><small>{[b.type_title, placeOf(b), b.status === "cancelled" ? t("bk_cancelled") : ""].filter(Boolean).join(" · ")}</small></button>
        <span class="wh">{when(b)}</span>
        {#if live && b.status === "confirmed"}<button class="btn sm" onclick={() => cancel(b)}>{t("bk_cancel")}</button>{/if}
      </div>
    {/each}
  </div>
{/snippet}

<h2 class="gl">{t("bk_next")}</h2>
{#if bk.upcoming.length}{@render rows(bk.upcoming, true)}{:else}<p class="empty">{t("bk_noUpcoming")}</p>{/if}
<button class="more" aria-expanded={!!past} onclick={() => void togglePast()}>{past ? t("bk_hidePast") : t("bk_showPast")}</button>
{#if past}{#if past.length}{@render rows(past, false)}{:else}<p class="empty">{t("bk_noPast")}</p>{/if}{/if}

<style>
  .new{display:inline-flex;align-items:center;gap:0.375rem}
  .intro{color:var(--muted);font-size:0.8125rem;margin:0 0.25rem 0.5rem}
  .warn{display:flex;gap:0.5rem;align-items:center;background:color-mix(in srgb,var(--orange) 12%,var(--bg));border-radius:12px;padding:0.625rem 0.875rem;margin:0 0 0.5rem;font-size:0.875rem}
  .req{border:1px solid color-mix(in srgb,var(--orange) 45%,var(--line));background:color-mix(in srgb,var(--orange) 7%,var(--bg));border-radius:12px;padding:0.75rem 0.875rem;display:grid;gap:0.5rem;margin-bottom:0.625rem;font-size:0.8125rem}
  .who{display:flex;align-items:center;gap:0.625rem}
  .open{display:grid;text-align:left;min-width:0;flex:1}
  .open small{color:var(--muted);font-size:0.75rem;overflow-wrap:anywhere}
  .quote{margin:0}
  .gl{font-size:0.75rem;font-weight:600;color:var(--muted);margin:1rem 0.25rem 0.5rem}
  .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(21rem,100%),1fr));gap:0.75rem}
  .card{display:flex;flex-direction:column;gap:0.5rem;border:1px solid var(--line);border-radius:12px;padding:0.75rem 0.875rem;background:var(--bg);font-size:0.8125rem;min-width:0}
  .card.cur{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
  .t1{display:flex;align-items:center;gap:0.5rem;font-weight:700;font-size:0.875rem}
  .t1 i{width:3px;height:1rem;border-radius:2px;background:var(--cc);flex:none}
  .t1 .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .card .tag.on{background:color-mix(in srgb,var(--green) 14%,var(--bg));color:var(--green)}
  .meta{color:var(--muted)}
  .tags{display:flex;gap:0.375rem;flex-wrap:wrap;align-items:center}
  .link{display:flex;align-items:center;gap:0.375rem;background:var(--fill);border-radius:99px;padding:0.25rem 0.25rem 0.25rem 0.75rem;min-width:0}
  .link code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.75rem}
  .link .btn{background:var(--bg);display:inline-flex;align-items:center;gap:0.25rem;border-radius:99px}
  .inl{display:flex;align-items:center;gap:0.5rem;color:var(--muted);margin-right:auto}
  .list{border:1px solid var(--line);border-radius:12px;background:var(--bg);overflow:hidden;font-size:0.8125rem}
  .row{display:flex;align-items:center;gap:0.75rem;padding:0.5rem 0.875rem;flex-wrap:wrap}
  .row+.row{border-top:1px solid var(--line)}
  .wh{color:var(--muted);font-size:0.75rem}
  .more{color:var(--accent);font-weight:600;font-size:0.8125rem;align-self:flex-start;margin:0.75rem 0.25rem}
  .empty{color:var(--muted);font-size:0.8125rem;margin:0 0.25rem}
</style>
