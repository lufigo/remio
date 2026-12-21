<script lang="ts">
  import { addDays, CAL_COLORS, isoWeek, occurrences, weekStart, firstDay, localMs, daysOf, type CalendarT } from "../../lib/calendar";
  import { fmtDayLong, fmtMonthYear, fmtWeekdayNarrow, locale } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { collapse } from "../../lib/motion";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import { bk } from "../../lib/bookings.svelte";

  const view = $derived(store.view.kind === "calendar" ? store.view : null);
  const bkPage = $derived(store.view.kind === "bookings" ? store.view.page : null);
  // the waiting requests show as a count beside "Rezervace" (D-108)
  $effect(() => { if (store.calReady && !bk.loaded) void bk.load(); });
  const first = $derived(firstDay(locale()));
  // the small month browses on its own; it follows the main view when that moves to another month
  let shown = $state<string | null>(null);
  $effect(() => { if (view) shown = view.date.slice(0, 8) + "01"; });
  const month = $derived(shown ?? store.today.slice(0, 8) + "01");
  const gridStart = $derived(weekStart(month, first));
  const days = $derived(Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)));
  const weekRange = $derived(view?.mode === "week" ? [weekStart(view.date, first), addDays(weekStart(view.date, first), 6)] : null);
  const busyDays = $derived.by(() => {
    if (!store.calReady) return new Set<string>();
    const set = new Set<string>();
    for (const o of occurrences(store.recs.event, store.calMap, localMs(days[0]!), localMs(addDays(days[41]!, 1)), undefined, store.invited)) {
      const [a, b] = daysOf(o);
      for (let d = a; d <= b; d = addDays(d, 1)) set.add(d);
    }
    return set;
  });
  const mine = $derived(store.calendars.filter((c) => c.role === "owner"));
  const shared = $derived(store.calendars.filter((c) => c.role !== "owner"));

  let editing = $state<{ id: string | null; name: string; color: string } | null>(null);
  function save(e: SubmitEvent) {
    e.preventDefault();
    const ed = editing!, name = ed.name.trim();
    if (!name) return;
    const c = ed.id ? store.calMap.get(ed.id) : null;
    if (c) store.updateCalendar(c, { name, color: ed.color }); else store.createCalendar(name, ed.color);
    editing = null;
  }
  /** Picks a .ics file for the import preview (D-093), the same as dropping one on the calendar. */
  function pickIcs(calendarId: string) {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: ".ics,text/calendar" });
    input.onchange = async () => {
      const f = input.files?.[0];
      if (f) store.calImport = { name: f.name, ics: await f.text(), calendarId };
    };
    input.click();
  }
  function menu(e: MouseEvent, c: CalendarT) {
    const canWrite = c.role === "owner" || c.role === "write";
    store.openMenu(e, [
      { label: c.role === "owner" ? t("calShareSettings") : t("calSettings"), icon: c.role === "owner" ? "share" : "settings", run: () => { store.calSel = null; store.selectedId = null; store.calShareId = c.id; } },
      ...(canWrite && c.kind === "local" ? [{ label: t("calImportIcs"), icon: "upload", run: () => pickIcs(c.id) }] : []),
      ...(c.role === "owner" ? [{ label: t("calEdit"), icon: "edit", run: () => (editing = { id: c.id, name: c.name, color: c.color }) }] : []),
      { label: c.hidden ? t("calShow") : t("calHide"), icon: c.hidden ? "eye" : "eyeoff", run: () => store.setCalendarPersonal(c, { hidden: !c.hidden }) },
      ...(c.role === "owner" && mine.length > 1 ? ["sep" as const, { label: t("calDelete"), icon: "trash", danger: true, run: () => store.deleteCalendar(c) }] : []),
    ]);
  }
  const ROLE = { busy: "roleBusy", read: "roleRead", write: "roleWrite", owner: "roleWrite" } as const;
  const KIND = { subscription: { icon: "rss", label: "calKindSub" }, holidays: { icon: "world", label: "calKindHolidays" }, caldav: { icon: "server", label: "calKindCaldav" } } as const;
  const kindOf = (c: CalendarT) => (c.kind in KIND ? KIND[c.kind as keyof typeof KIND] : null);
  function addMenu(e: MouseEvent) {
    store.openMenu(e, [
      { label: t("calNew"), icon: "plus", run: () => (editing = { id: null, name: "", color: CAL_COLORS[(mine.length + 1) % CAL_COLORS.length]! }) },
      "sep",
      { label: t("calAddSub"), icon: "rss", run: () => (store.calAdd = "subscription") },
      { label: t("calAddHolidays"), icon: "world", run: () => (store.calAdd = "holidays") },
      { label: t("calAddCaldav"), icon: "server", run: () => (store.calAdd = "caldav") },
    ]);
  }
  /** Pending invitations with their first start, soonest first. */
  const pending = $derived(store.pendingInvites.map((i) => {
    const r = store.recs.event[i.eventId]!;
    return { i, title: String(r.fields.title?.v ?? "") || t("untitled"), start: String(r.fields.start?.v ?? "") };
  }).sort((a, b) => (a.start < b.start ? -1 : 1)));
</script>

<div class="mm" aria-label={t("calMiniMonth")}>
  <div class="mmh">
    <b>{fmtMonthYear(month)}</b>
    <span>
      <button aria-label={t("calPrevMonth")} onclick={() => (shown = addDays(month, -1).slice(0, 8) + "01")}><Icon name="chevleft" size={16} /></button>
      <button aria-label={t("calNextMonth")} onclick={() => (shown = addDays(month, 32).slice(0, 8) + "01")}><Icon name="chev" size={16} /></button>
    </span>
  </div>
  <div class="mmg" role="grid">
    {#each days.slice(0, 7) as d (d)}<span class="dn" role="columnheader">{fmtWeekdayNarrow(d)}</span>{/each}
    {#each days as d (d)}
      <button role="gridcell" class:out={d.slice(0, 7) !== month.slice(0, 7)} class:today={d === store.today} class:sel={view?.date === d && view.mode !== "week"}
        class:wk={!!weekRange && d >= weekRange[0]! && d <= weekRange[1]!}
        aria-label={`${d}${busyDays.has(d) ? `, ${t("calHasEvents")}` : ""}`} aria-current={d === store.today ? "date" : undefined}
        onclick={() => store.go({ kind: "calendar", mode: view?.mode === "month" || view?.mode === "year" ? "day" : (view?.mode ?? "day"), date: d })}>
        {+d.slice(8)}{#if busyDays.has(d)}<i></i>{/if}
      </button>
    {/each}
  </div>
  {#if view?.mode === "week"}<span class="sr">{t("calWeekN", String(isoWeek(view.date)))}</span>{/if}
</div>

{#snippet row(c: CalendarT)}
  <li out:collapse|local>
    <div class="kcr" oncontextmenu={(e) => menu(e, c)} role="group" aria-label={c.name}>
      <button class="kcb" class:off={c.hidden} style:--cc={c.color} role="checkbox" aria-checked={!c.hidden} aria-label={c.name}
        onclick={() => store.setCalendarPersonal(c, { hidden: !c.hidden })}>{#if !c.hidden}<Icon name="check" size={12} />{/if}</button>
      <span class="kcn">{c.name}</span>
      {#if c.syncError}<span class="kerr" role="img" aria-label={`${t("calSyncFailed")}: ${t(`calErr_${c.syncError}` as never) ?? c.syncError}`} title={t("calSyncFailed")}><Icon name="alert" size={15} /></span>{/if}
      {#if kindOf(c)}<span class="kr" role="img" aria-label={t(kindOf(c)!.label)} title={t(kindOf(c)!.label)}><Icon name={kindOf(c)!.icon} size={15} /></span>{/if}
      {#if c.role === "busy" || c.role === "read"}<span class="pill">{t(ROLE[c.role])}</span>
      {:else if c.shared}<span class="kr" role="img" aria-label={t("sharedWith")}><Icon name="group" size={15} /></span>{/if}
      <button class="more" aria-label={`${t("moreActions")}: ${c.name}`} onclick={(e) => menu(e, c)}><Icon name="dots" size={16} /></button>
    </div>
  </li>
{/snippet}

{#if pending.length}
  <h2>{t("calInvitations")}</h2>
  <ul>
    {#each pending as p (p.i.id)}
      <li><button class="kinv" onclick={() => { store.go({ kind: "calendar", mode: view?.mode ?? "week", date: p.start.slice(0, 10) }); store.calSel = { id: p.i.eventId, rid: null }; }}>
        <span class="kcn">{p.title}</span><small>{fmtDayLong(p.start.slice(0, 10))}{p.start.length > 10 ? ` ${p.start.slice(11, 16)}` : ""}</small>
      </button></li>
    {/each}
  </ul>
{/if}

<h2>{t("calMine")}</h2>
<ul>{#each mine as c (c.id)}{@render row(c)}{/each}</ul>
{#if shared.length}
  <h2>{t("calShared")}</h2>
  <ul>{#each shared as c (c.id)}{@render row(c)}{/each}</ul>
{/if}

{#if editing}
  <form onsubmit={save}>
    <!-- svelte-ignore a11y_autofocus -->
    <input bind:value={editing.name} placeholder={t("calName")} aria-label={t("calName")} maxlength="200" autofocus onkeydown={(e) => { if (e.key === "Escape") editing = null; }} />
    <div class="sw">
      {#each CAL_COLORS as c (c)}
        <button type="button" class="swatch" class:sel={editing.color === c} style:--c={c} aria-label={c} aria-pressed={editing.color === c} onclick={() => (editing!.color = c)}></button>
      {/each}
    </div>
    <div class="acts"><button class="btn primary" type="submit">{editing.id ? t("save") : t("create")}</button><button class="btn" type="button" onclick={() => (editing = null)}>{t("cancel")}</button></div>
  </form>
{:else}
  <button class="add" aria-haspopup="menu" onclick={addMenu}>+ {t("calAddCal")}</button>
{/if}


<h2>{t("bk_section")}</h2>
<ul>
  <li><button class="kcr nav" class:cur={bkPage === "home" || bkPage === "type" || bkPage === "request"} aria-current={bkPage === "home" ? "page" : undefined} onclick={() => store.go({ kind: "bookings", page: "home", id: null })}>
    <Icon name="calsched" size={16} /><span class="kcn">{t("bk_title")}</span>{#if bk.pending.length + bk.invites.length}<span class="cnt" aria-label={t("bk_pendingN", String(bk.pending.length + bk.invites.length))}>{bk.pending.length + bk.invites.length}</span>{/if}</button></li>
  <li><button class="kcr nav" class:cur={bkPage === "free"} aria-current={bkPage === "free" ? "page" : undefined} onclick={() => store.go({ kind: "bookings", page: "free", id: null })}>
    <Icon name="clock" size={16} /><span class="kcn">{t("bk_freeTitle")}</span></button></li>
</ul>

{#if store.lists.length}
  <h2>{t("calTasksLayer")}</h2>
  <ul>
    {#each store.lists as l (l.id)}
      {@const on = !store.calTasksOff.has(l.id)}
      <li><div class="kcr">
        <button class="kcb round" class:off={!on} style:--cc={l.color ?? "#8e8e93"} role="checkbox" aria-checked={on} aria-label={`${t("calTasksOf")}: ${l.name}`}
          onclick={() => store.toggleTaskLayer(l.id)}>{#if on}<Icon name="check" size={12} />{/if}</button>
        <span class="kcn">{l.name}</span>
      </div></li>
    {/each}
  </ul>
{/if}

<style>
  .mm{margin:0 0.125rem 0.375rem}
  .mmh{display:flex;align-items:center;justify-content:space-between;margin:0 0.25rem 0.375rem;font-size:0.875rem}
  .mmh span{display:flex;gap:0.25rem;color:var(--muted)}
  .mmh button{width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:7px}
  @media (hover:hover) and (pointer:fine){.mmh button:hover,.more:hover{background:color-mix(in srgb,var(--ink) 8%,transparent)}}
  .mmg{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));row-gap:2px;text-align:center;font-size:0.75rem;font-variant-numeric:tabular-nums}
  .mmg>*{height:1.625rem;display:grid;place-items:center;position:relative}
  /* today and the chosen day are a circle behind the number, whatever the column width; the week band stays full width */
  .mmg button{isolation:isolate}
  .mmg button::before{content:"";position:absolute;inset:0;margin:auto;width:1.625rem;height:1.625rem;border-radius:50%;z-index:-1}
  .mmg .dn{font-size:0.65625rem;font-weight:600;color:var(--muted);height:1.25rem}
  .mmg .out{color:var(--muted);opacity:.6}
  .mmg .wk{background:color-mix(in srgb,var(--accent) 10%,transparent);border-radius:0}
  .mmg .sel::before{box-shadow:inset 0 0 0 1.5px var(--ink)}
  .mmg .today{color:#fff;font-weight:700;opacity:1}
  .mmg .today::before{background:var(--today);box-shadow:none}
  .mmg i{position:absolute;bottom:2px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:50%;background:var(--muted)}
  .mmg .today i{background:#fff}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  h2{font-size:0.75rem;font-weight:600;color:var(--muted);margin:0.875rem 0.375rem 0.25rem}
  ul{list-style:none;margin:0;padding:0}
  .kcr{display:flex;align-items:center;gap:0.625rem;min-height:2rem;padding:0 0.25rem 0 0.375rem;border-radius:8px;font-size:0.875rem}
  .kcb{width:18px;height:18px;border-radius:5px;background:var(--cc);color:#fff;display:grid;place-items:center;flex:none;transition:transform 120ms var(--ease-out)}
  .kcb:active{transform:scale(.9)}
  .kcb :global(.i){stroke-width:3.2}
  .kcb.round{border-radius:50%}
  .kcb.off{background:transparent;box-shadow:inset 0 0 0 2px var(--cc)}
  .kcn{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .kr{color:var(--muted);display:flex}
  .kerr{color:var(--danger,#c0204a);display:flex}
  .kinv{display:grid;width:100%;text-align:left;padding:0.25rem 0.375rem;border-radius:8px;font-size:0.875rem;min-width:0}
  .kinv small{color:var(--muted);font-size:0.75rem}
  @media (hover:hover) and (pointer:fine){.kinv:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}}
  .pill{font-size:0.6875rem;font-weight:600;background:var(--fill);color:var(--muted);border-radius:99px;padding:1px 0.5rem;white-space:nowrap}
  .more{width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:7px;color:var(--muted);opacity:0}
  .kcr:hover .more,.more:focus-visible{opacity:1}
  @media (hover:none){.more{opacity:1}}
  form{display:grid;gap:0.5rem;margin:0.5rem 0.25rem 0}
  .sw{display:flex;gap:0.375rem;flex-wrap:wrap}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.sel{box-shadow:0 0 0 2px var(--side),0 0 0 4px var(--c)}
  .acts{display:flex;gap:0.5rem}
  .nav{width:100%;text-align:left;color:var(--ink)}
  .nav :global(.i){color:var(--muted)}
  .nav.cur{background:var(--sel);font-weight:600}
  @media (hover:hover) and (pointer:fine){.nav:not(.cur):hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}}
  .cnt{font-size:0.6875rem;font-weight:700;background:#c46f00;color:#fff;border-radius:99px;padding:0 0.4375rem;min-width:1.25rem;text-align:center}
  .add{color:var(--accent);font-weight:600;font-size:0.875rem;padding:0.5rem 0.375rem;text-align:left}
</style>
