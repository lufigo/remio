<script lang="ts">
  import { bk } from "../../lib/bookings.svelte";
  import { addDays, layoutDay, localDate, localMs, occurrences } from "../../lib/calendar";
  import { fmtDayLong, fmtHour, fmtRange } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  /** A booking request (WebRezZadost, D-108): the guest's answers beside the day it lands on. */
  let { id }: { id: string | null } = $props();
  const b = $derived([...bk.pending, ...bk.upcoming].find((x) => x.id === id) ?? null);
  const type = $derived(b ? bk.types.find((x) => x.id === b.type_id) ?? null : null);
  const s = $derived(b ? Date.parse(b.start) : 0), e = $derived(b ? Date.parse(b.end) : 0);
  const day = $derived(b ? localDate(s) : store.today);
  let busy = $state(false);

  // the day column: the hours around the request, with my events of that day
  const occ = $derived(b && store.calReady ? occurrences(store.recs.event, store.calMap, localMs(day), localMs(addDays(day, 1)), undefined, store.invited).filter((o) => !o.allDay) : []);
  const startH = $derived(Math.max(0, Math.min(8, new Date(s).getHours() - 2)));
  const endH = $derived(Math.min(24, Math.max(startH + 8, new Date(e).getHours() + 3)));
  const HOUR = 52;
  const top = (ms: number) => ((ms - localMs(day)) / 3600000 - startH) * HOUR;
  const placed = $derived(layoutDay(occ.filter((o) => o.endMs > localMs(day) + startH * 3600000 && o.startMs < localMs(day) + endH * 3600000)));

  async function act(action: "approve" | "decline" | "propose") {
    if (!b || busy) return;
    if (action === "decline" && !confirm(t("bk_declineQ", b.guest_name))) return;
    busy = true;
    const ok = await bk.decide(b.id, action);
    busy = false;
    if (ok) store.go({ kind: "bookings", page: "home", id: null });
  }
  const LOC = { video: "video", place: "mappin", phone: "phone", none: "mappin" } as const;
</script>

<button class="kback" onclick={() => store.go({ kind: "bookings", page: "home", id: null })}><Icon name="chevleft" size={16} />{t("bk_title")}</button>
{#if !b}
  <p class="note">{t("bk_requestGone")}</p>
{:else}
  <div class="ktb">
    <div class="ktt"><h1>{b.status === "pending" ? t("bk_request") : t("bk_booking")}</h1><span>{b.type_title} · {t("bk_came", fmtDayLong(localDate(Date.parse(b.created_at))))}</span></div>
  </div>
  <div class="two">
    <div class="left">
      <div class="card" class:wait={b.status === "pending"}>
        <div class="ph"><span class="av" style:--c="#0e7c86" aria-hidden="true">{b.guest_name.trim().charAt(0).toUpperCase()}</span>{b.guest_name}
          {#if b.status === "pending"}<span class="tag wait">{t("bk_waitsForYou")}</span>{:else}<span class="tag">{t(`bk_st_${b.status}`)}</span>{/if}</div>
        <div class="meta">
          <span><Icon name="cal" size={14} />{fmtDayLong(day)}, {fmtRange(s, e)}</span>
          {#if type && type.location_kind !== "none"}<span><Icon name={LOC[type.location_kind]} size={14} />{type.location_kind === "video" ? t("bk_loc_video") : type.location}</span>{/if}
          <span><Icon name="world" size={14} />{t("bk_guestTz", b.guest_tz)}</span>
        </div>
        <dl>
          <dt>{t("bk_email")}</dt><dd><a href={`mailto:${b.guest_email}`}>{b.guest_email}</a></dd>
          {#each b.answers as a, i (i)}<dt>{a.label}</dt><dd>{a.answer}</dd>{/each}
        </dl>
        {#if b.status === "pending"}
          <div class="acts">
            <button class="btn primary" disabled={busy} onclick={() => void act("approve")}><Icon name="check" size={16} /> {t("bk_approve")}</button>
            <button class="btn" disabled={busy} onclick={() => void act("propose")}>{t("bk_propose")}</button>
            <button class="btn danger" disabled={busy} onclick={() => void act("decline")}>{t("bk_decline")}</button>
          </div>
        {:else if b.event_id}
          <div class="acts"><button class="btn" onclick={() => { store.go({ kind: "calendar", mode: "week", date: day }); store.calSel = { id: b.event_id!, rid: null }; }}>{t("bk_openEvent")}</button></div>
        {/if}
      </div>
      {#if b.status === "pending"}<p class="note">{t("bk_requestHint")}</p>{/if}
    </div>
    <div class="dayc" aria-label={fmtDayLong(day)}>
      <b>{fmtDayLong(day)}</b>
      <div class="grid" style:height={`${(endH - startH) * HOUR}px`}>
        {#each Array.from({ length: endH - startH }, (_, i) => startH + i) as hr (hr)}
          <div class="hr" style:top={`${(hr - startH) * HOUR}px`}><span>{fmtHour(hr)}</span></div>
        {/each}
        {#each placed as p (p.item.key)}
          {@const mine = p.item.master.id === b.event_id}
          <div class="ev" class:req={mine && b.status === "pending"} style:--ec={p.item.ev.color ?? p.item.cal.color}
            style:top={`${Math.max(0, top(p.item.startMs))}px`} style:height={`${Math.max(18, top(p.item.endMs) - Math.max(0, top(p.item.startMs)))}px`}
            style:left={`calc(3rem + (100% - 3.5rem) * ${p.col / p.cols})`} style:width={`calc((100% - 3.5rem) / ${p.cols})`}>
            {mine && b.status === "pending" ? t("bk_waitingFor", b.guest_name) : p.item.ev.busy ? t("calBusy") : p.item.ev.title || t("untitled")}
          </div>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .two{display:grid;grid-template-columns:minmax(0,35rem) 21rem;gap:1.5rem;align-items:start}
  @media (max-width:1000px){.two{grid-template-columns:minmax(0,1fr)}}
  .left{display:flex;flex-direction:column;gap:0.75rem}
  .card{display:flex;flex-direction:column;gap:0.75rem;border:1px solid var(--line);border-radius:14px;padding:1.125rem 1.25rem;background:var(--bg)}
  .card.wait{border-color:color-mix(in srgb,#c46f00 45%,var(--line));background:color-mix(in srgb,#c46f00 6%,var(--bg))}
  .ph{display:flex;align-items:center;gap:0.625rem;font-weight:700;font-size:1.125rem}
  .ph .tag{margin-left:auto}
  .meta{display:flex;flex-wrap:wrap;gap:0.375rem 1rem;color:var(--muted);font-size:0.875rem}
  .meta span{display:inline-flex;align-items:center;gap:0.375rem}
  dl{display:grid;grid-template-columns:max-content 1fr;gap:0.375rem 1rem;margin:0;font-size:0.875rem}
  dt{color:var(--muted)}
  dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
  .acts .btn{display:inline-flex;align-items:center;gap:0.375rem}
  .dayc{border:1px solid var(--line);border-radius:14px;padding:0.875rem;background:var(--bg)}
  .dayc b{display:block;margin-bottom:0.625rem}
  .grid{position:relative}
  .hr{position:absolute;left:0;right:0;border-top:1px solid var(--line);font-size:0.6875rem;color:var(--muted)}
  .hr span{background:var(--bg);padding-right:0.375rem;position:relative;top:-0.5rem}
  .ev{position:absolute;border-radius:7px;background:color-mix(in srgb,var(--ec) 14%,var(--bg));border-left:3px solid var(--ec);font-size:0.75rem;font-weight:600;padding:0.125rem 0.5rem;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .ev.req{background:repeating-linear-gradient(135deg,color-mix(in srgb,#c46f00 16%,var(--bg)) 0 6px,color-mix(in srgb,#c46f00 8%,var(--bg)) 6px 12px);border:1.5px dashed #c46f00;border-left-width:3px;border-left-style:solid}
</style>
