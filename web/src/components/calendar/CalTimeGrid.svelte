<script lang="ts">
  import { onMount, tick } from "svelte";
  import { addDays, daysBetween, instantOf, layoutDay, localDate, localMs, wallIn, type Occ, type TaskOcc } from "../../lib/calendar";
  import { fmtHour, fmtRange, fmtTime, fmtWeekdayShort } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import { evLabel } from "./label";
  import { dragEvent, dragged, droppedOn, grab, hasEvent, hasTask, hhmm, TASK_MIME } from "./dnd";
  import TaskChip from "./TaskChip.svelte";

  let { days, occ, tasks = [] }: { days: string[]; occ: Occ[]; tasks?: TaskOcc[] } = $props();

  const SNAP = 15 * 60000, DAY = 86400000;
  let scroller = $state<HTMLElement>();
  let cols = $state<HTMLElement>();
  let now = $state(Date.now());
  onMount(() => {
    const id = setInterval(() => (now = Date.now()), 60_000); // the now line jumps once a minute, no transition (D-102)
    return () => clearInterval(id);
  });
  // open at 7:00 or at the first event of the range, whichever is earlier
  onMount(() => {
    const firstTimed = occ.find((o) => !o.allDay && localDate(o.startMs) >= days[0]!);
    const h = Math.min(7, firstTimed ? new Date(firstTimed.startMs).getHours() : 7);
    void tick().then(() => { if (scroller) scroller.scrollTop = (h - 0.25) * hourPx(); });
  });
  const hourPx = () => (cols?.clientHeight ?? 1248) / 24;
  const hoursOf = (ms: number) => { const d = new Date(ms); return d.getHours() + d.getMinutes() / 60; };

  const timed = $derived(occ.filter((o) => !o.allDay));
  const allDay = $derived(occ.filter((o) => o.allDay));
  type Seg = { key: string; o?: Occ; tk?: TaskOcc; startMs: number; endMs: number; cut: boolean };
  /** Per day: the timed segments that fall in it, events and timed tasks side by side where they overlap. */
  const perDay = $derived(days.map((d) => {
    const a = localMs(d), b = localMs(addDays(d, 1));
    const seg: Seg[] = timed.filter((o) => o.startMs < b && Math.max(o.endMs, o.startMs + 1) > a)
      .map((o) => ({ key: o.key, o, startMs: Math.max(o.startMs, a), endMs: Math.min(Math.max(o.endMs, o.startMs + SNAP), b), cut: o.startMs < a }));
    for (const tk of tasks) if (tk.time && tk.date === d) seg.push({ key: tk.key, tk, startMs: tk.startMs, endMs: Math.min(tk.endMs, b), cut: false });
    return layoutDay(seg);
  }));
  /** Tasks without a time go under the all-day events, one row each (D-094). */
  const dayTasks = $derived(days.map((d) => tasks.filter((tk) => !tk.time && tk.date === d)));
  const taskRows = $derived(Math.max(0, ...dayTasks.map((l) => l.length)));
  /** A task dropped on the grid gets that day and the time under the pointer, snapped like events; in the all-day lane it loses its time. */
  function dropTask(e: DragEvent, timed: boolean) {
    if (!timed && hasEvent(e) && dragged.o) {
      e.preventDefault();
      const to = droppedOn(dragged.o, dragged.day, days[laneDay(e)]!);
      if (to) store.editOcc(dragged.o, to);
      return;
    }
    const id = e.dataTransfer?.getData(TASK_MIME);
    const x = id ? store.tasks.find((q) => q.id === id) : null;
    if (!x) return;
    e.preventDefault();
    if (timed) { const p = at({ clientX: e.clientX, clientY: e.clientY - grab.y }); store.moveTask(x, days[p.day]!, hhmm(p.t)); return; }
    store.moveTask(x, days[laneDay(e)]!, null);
  }
  let lane = $state<HTMLElement>();
  /** The day column of the all-day lane under the pointer. */
  function laneDay(e: { clientX: number }) {
    const r = lane!.getBoundingClientRect();
    return Math.max(0, Math.min(days.length - 1, Math.floor(((e.clientX - r.left) / r.width) * days.length)));
  }
  // press on an empty place of the lane and drag over days: an all-day event across them
  let sweep = $state<{ a: number; b: number; moved: boolean } | null>(null);
  function newAllDay(a: number, b: number) {
    if (!store.defaultCalendar) return;
    store.calSel = null;
    const r = lane!.getBoundingClientRect(), w = r.width / days.length;
    store.calDraft = { start: days[a]!, end: addDays(days[b]!, 1), allDay: true, calendarId: store.defaultCalendar.id, title: "", x: r.left + (b + 1) * w, xl: r.left + a * w, y: r.bottom };
  }
  function laneDown(e: PointerEvent) {
    if (e.button !== 0 || e.pointerType === "touch" || !(e.target as HTMLElement).classList.contains("adc")) return;
    const d = laneDay(e);
    sweep = { a: d, b: d, moved: false };
    lane!.setPointerCapture(e.pointerId);
  }
  function laneMove(e: PointerEvent) {
    if (!sweep) return;
    const d = laneDay(e);
    if (d !== sweep.b) sweep = { a: sweep.a, b: d, moved: true };
  }
  function laneUp() {
    const s = sweep;
    sweep = null;
    if (s?.moved) newAllDay(Math.min(s.a, s.b), Math.max(s.a, s.b));
  }
  /** Columns under the drag, or under the drawn all-day draft. */
  const picked = $derived.by((): [number, number] | null => {
    if (sweep?.moved) return [Math.min(sweep.a, sweep.b), Math.max(sweep.a, sweep.b)];
    const d = store.calDraft;
    return d?.allDay ? [daysBetween(days[0]!, d.start), daysBetween(days[0]!, d.end) - 1] : null;
  });
  /** All-day events in lanes across the visible days. */
  const lanes = $derived.by(() => {
    const out: { o: Occ; from: number; to: number; lane: number }[] = [], ends: number[] = [];
    for (const o of allDay) {
      const from = Math.max(0, daysBetween(days[0]!, o.start)), to = Math.min(days.length - 1, daysBetween(days[0]!, o.end) - 1);
      if (to < from) continue;
      let lane = ends.findIndex((e) => e < from);
      if (lane < 0) { lane = ends.length; ends.push(to); } else ends[lane] = to;
      out.push({ o, from, to, lane });
    }
    return { items: out, count: ends.length };
  });

  // ---- drawing a new event and moving one: pointer, snapped to 15 minutes, the step shows at once (D-102) ----
  type Drag = { kind: "new" | "move" | "resize"; o?: Occ; day0: number; t0: number; day: number; t: number; moved: boolean; px: number; py: number };
  let drag = $state<Drag | null>(null);
  function at(e: { clientX: number; clientY: number }) {
    const r = cols!.getBoundingClientRect();
    const day = Math.max(0, Math.min(days.length - 1, Math.floor(((e.clientX - r.left) / r.width) * days.length)));
    const h = Math.max(0, Math.min(24, ((e.clientY - r.top) / r.height) * 24));
    return { day, t: Math.round((h * 3600000) / SNAP) * SNAP };
  }
  const msAt = (day: number, t: number) => localMs(days[day]!) + t; // wall offset; a DST day is off by its hour, rare enough for drawing
  function down(e: PointerEvent, o?: Occ, kind: Drag["kind"] = "new") {
    if (e.button !== 0) return;
    if (o && !store.canEditOcc(o)) return;
    if (!o && !store.defaultCalendar) return;
    const p = at(e);
    drag = { kind, o, day0: p.day, t0: p.t, day: p.day, t: p.t, moved: false, px: e.clientX, py: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (o) e.stopPropagation();
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.px, e.clientY - drag.py) < 4) return;
    const p = at(e);
    drag.moved = true; drag.day = p.day; drag.t = p.t;
  }
  /** Where the dragged event would land. */
  const ghost = $derived.by(() => {
    if (!drag?.moved || !drag.o) return null;
    const o = drag.o, dMs = (drag.day - drag.day0) * 86400000 + (drag.t - drag.t0);
    if (drag.kind === "move") return { o, startMs: o.startMs + dMs, endMs: o.endMs + dMs };
    return { o, startMs: o.startMs, endMs: Math.max(o.startMs + SNAP, o.endMs + dMs) };
  });
  /** The press and the pointer in grid order; a click without a drag is an hour. */
  function span(d: Drag): [number, number] {
    const p = d.day0 * DAY + d.t0, q = d.day * DAY + d.t, a = Math.min(p, q);
    return [a, d.moved ? Math.max(p, q, a + SNAP) : Math.min(a + 3600000, (d.day0 + 1) * DAY)];
  }
  const draftRange = $derived.by((): [number, number] | null => {
    if (drag?.kind === "new") return span(drag);
    const d = store.calDraft;
    if (!d || d.allDay) return null;
    const pos = (w: string) => daysBetween(days[0]!, w.slice(0, 10)) * DAY + hoursOf(localMs(w)) * 3600000;
    return [pos(d.start), pos(d.end)];
  });
  function up(e: PointerEvent) {
    const d = drag, g = ghost;
    drag = null;
    if (!d) return;
    if (d.kind === "new") {
      const [a, b] = span(d);
      const da = Math.floor(a / DAY), db = Math.floor((b - 1) / DAY); // an end at midnight belongs to the day before
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      store.calSel = null;
      store.calDraft = { start: wallIn(msAt(da, a - da * DAY), null), end: wallIn(msAt(db, b - db * DAY), null), allDay: false, calendarId: store.defaultCalendar!.id, title: "", x: r.left + ((d.day + 1) / days.length) * r.width, xl: r.left + (d.day / days.length) * r.width, y: e.clientY };
      return;
    }
    e.stopPropagation(); // the column below would see the same pointerup
    const o = d.o!;
    if (!d.moved) { store.calDraft = null; store.calSel = { id: o.master.id, rid: o.recurrenceId }; return; }
    if (!g || (g.startMs === o.startMs && g.endMs === o.endMs)) return;
    store.editOcc(o, { start: wallIn(g.startMs, o.startTz), end: wallIn(g.endMs, o.endTz) });
  }
  /** A series move waits for the scope question at its new place, the old place keeps an outline (D-103). */
  const pending = $derived(store.calAsk?.kind === "edit" && typeof store.calAsk.patch.start === "string" ? store.calAsk : null);
  const pendingAt = $derived(pending && !pending.occ.allDay ? {
    o: pending.occ, startMs: instantOf(String(pending.patch.start), pending.occ.startTz), endMs: instantOf(String(pending.patch.end), pending.occ.endTz),
  } : null);
  function keys(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(scroller?.querySelectorAll<HTMLElement>(".ke") ?? [])].sort((a, b) => Number(a.dataset.order) - Number(b.dataset.order));
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    items[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    e.preventDefault();
  }
  const order = $derived(new Map(occ.map((o, i) => [o.key, i])));
  const sel = (o: Occ) => store.calSel?.id === o.master.id && (store.calSel.rid ?? null) === (o.recurrenceId ?? null);
  const hours = Array.from({ length: 24 }, (_, h) => h);
</script>

<div class="kg" style:--nd={days.length} role="grid" aria-label={t("calGrid")} tabindex="-1" onkeydown={keys}>
  <div class="head">
    <div class="g0"></div>
    {#each days as d (d)}
      <button class="kh" class:today={d === store.today} aria-current={d === store.today ? "date" : undefined} onclick={() => store.go({ kind: "calendar", mode: "day", date: d })}>
        <span class="khi"><span>{fmtWeekdayShort(d)}</span><b>{+d.slice(8)}</b></span>
      </button>
    {/each}
    <div class="g0 adl">{t("calAllDay")}</div>
    <div class="ad" bind:this={lane} style:--lanes={Math.max(1, lanes.count + taskRows)} role="presentation"
      onpointerdown={laneDown} onpointermove={laneMove} onpointerup={laneUp} onpointercancel={() => (sweep = null)}
      ondragover={(e) => { if (hasTask(e) || hasEvent(e)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "move"; } }} ondrop={(e) => dropTask(e, false)}>
      {#each days as d, i (d)}<div class="adc" class:picked={!!picked && i >= picked[0] && i <= picked[1]} style:grid-column={i + 1} role="presentation" ondblclick={() => newAllDay(i, i)}></div>{/each}
      {#each lanes.items as l (l.o.key)}
        <button class="kad" class:sel={sel(l.o)} class:busy={l.o.ev.busy} style:--ec={l.o.ev.color ?? l.o.cal.color} style:grid-column="{l.from + 1} / {l.to + 2}" style:grid-row={l.lane + 1}
          data-order={order.get(l.o.key)} data-ev={`${l.o.master.id}|${l.o.recurrenceId ?? ""}`} aria-label={evLabel(l.o)} draggable={store.canEditOcc(l.o)} ondragstart={(e) => dragEvent(e, l.o, days[laneDay(e)]!)} onclick={() => { store.calDraft = null; store.calSel = { id: l.o.master.id, rid: l.o.recurrenceId }; }}>
          {l.o.ev.busy ? t("calBusy") : l.o.ev.title || t("untitled")}
        </button>
      {/each}
      {#each dayTasks as list, i (days[i])}
        {#each list as tk, k (tk.key)}<div class="kat" style:grid-column={i + 1} style:grid-row={lanes.count + k + 1}><TaskChip item={tk} /></div>{/each}
      {/each}
    </div>
  </div>
  <div class="scroll" bind:this={scroller}>
    <div class="body">
      <div class="kt" aria-hidden="true">{#each hours as h (h)}<span style:top="{(h / 24) * 100}%">{h ? fmtHour(h) : ""}</span>{/each}</div>
      <div class="cols" bind:this={cols} role="presentation" onpointerdown={(e) => down(e)} onpointermove={move} onpointerup={up}
        ondragover={(e) => { if (hasTask(e)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "move"; } }} ondrop={(e) => dropTask(e, true)}>
        {#each days as d, i (d)}
          <div class="kd" class:today={d === store.today}>
            {#each perDay[i]! as s (s.item.key)}
              {#if s.item.tk}
                <div class="ktk" style:top="{(hoursOf(s.item.startMs) / 24) * 100}%" style:left="calc({(s.col / s.cols) * 100}% + 1px)" style:width="calc({(1 / s.cols) * 100}% - 4px)"><TaskChip item={s.item.tk} time={s.cols === 1} /></div>
              {:else}
              {@const o = s.item.o!}
              {@const top = hoursOf(s.item.startMs)}
              {@const bottom = s.item.endMs >= localMs(addDays(d, 1)) ? 24 : hoursOf(s.item.endMs)}
              {@const short = bottom - top < 0.75}
              {#if o.ev.travelMin && !s.item.cut}
                <div class="ktv" style:--ec={o.ev.color ?? o.cal.color} style:top="{(Math.max(0, top - o.ev.travelMin / 60) / 24) * 100}%" style:height="{((Math.min(top, o.ev.travelMin / 60)) / 24) * 100}%"
                  style:left="calc({(s.col / s.cols) * 100}% + 1px)" style:width="calc({(1 / s.cols) * 100}% - 4px)" aria-hidden="true"><Icon name="car" size={10} />{o.ev.travelMin} min</div>
              {/if}
              <button class="ke" class:one={short} class:sel={sel(o)} class:busy={o.ev.busy} class:tent={o.ev.status === "tentative"} class:free={o.ev.transparency === "free"}
                class:lift={drag?.o?.key === o.key && drag.moved} class:waiting={pending?.occ.key === o.key}
                style:--ec={o.ev.color ?? o.cal.color} style:top="{(top / 24) * 100}%" style:height="max(1.25rem, {((bottom - top) / 24) * 100}%)"
                style:left="calc({(s.col / s.cols) * 100}% + 1px)" style:width="calc({(1 / s.cols) * 100}% - 4px)"
                data-order={order.get(o.key)} data-ev={`${o.master.id}|${o.recurrenceId ?? ""}`} aria-label={evLabel(o)}
                onpointerdown={(e) => down(e, o, "move")} onpointermove={move} onpointerup={up}
                onkeydown={(e) => { if (e.key === "Enter") { store.calDraft = null; store.calSel = { id: o.master.id, rid: o.recurrenceId }; } }}>
                <b>{o.ev.busy ? t("calBusy") : o.ev.title || t("untitled")}</b>
                {#if !short || s.cols === 1}<span class="km">{fmtTime(o.startMs)}{#if !short && o.ev.location}{` · ${o.ev.location}`}{/if}</span>{/if}
                <span class="kic">{#if o.recurring}<Icon name="repeat" size={11} />{/if}{#if o.ev.conferenceUrl}<Icon name="video" size={11} />{/if}{#if o.ev.private}<Icon name="lock" size={11} />{/if}</span>
                {#if store.canEditOcc(o)}<span class="grip" role="presentation" onpointerdown={(e) => down(e, o, "resize")}></span>{/if}
              </button>
              {/if}
            {/each}
            {#if ghost && ghost.o && localDate(ghost.startMs) === d}
              <div class="ke ghost" style:--ec={ghost.o.ev.color ?? ghost.o.cal.color} style:top="{(hoursOf(ghost.startMs) / 24) * 100}%"
                style:height="{(Math.max(0.25, (localDate(ghost.endMs) === d ? hoursOf(ghost.endMs) : 24) - hoursOf(ghost.startMs)) / 24) * 100}%">
                <b>{ghost.o.ev.title || t("untitled")}</b><span class="km">{fmtRange(ghost.startMs, ghost.endMs)}</span>
              </div>
            {/if}
            {#if pendingAt && localDate(pendingAt.startMs) === d && !drag}
              <div class="ke ghost" style:--ec={pendingAt.o.ev.color ?? pendingAt.o.cal.color} style:top="{(hoursOf(pendingAt.startMs) / 24) * 100}%"
                style:height="{(Math.max(0.25, (localDate(pendingAt.endMs) === d ? hoursOf(pendingAt.endMs) : 24) - hoursOf(pendingAt.startMs)) / 24) * 100}%">
                <b>{pendingAt.o.ev.title || t("untitled")}</b><span class="km">{fmtRange(pendingAt.startMs, pendingAt.endMs)}</span></div>
            {/if}
            {#if draftRange && draftRange[0] < (i + 1) * DAY && draftRange[1] > i * DAY}
              {@const from = Math.max(0, draftRange[0] - i * DAY)}
              {@const to = Math.min(DAY, draftRange[1] - i * DAY)}
              <!-- a press on the drawn event goes back to its title instead of drawing a new one -->
              <div class="ke draft" role="presentation" onpointerdown={(e) => { if (store.calDraft) { e.stopPropagation(); document.querySelector<HTMLInputElement>(".pop .ttl")?.focus(); } }} style:--ec={store.calMap.get(store.calDraft?.calendarId ?? "")?.color ?? store.defaultCalendar?.color ?? "var(--accent)"}
                style:top="{(from / DAY) * 100}%" style:height="{((to - from) / DAY) * 100}%">
                <b>{store.calDraft?.title || t("calNewEvent")}</b><span class="km">{fmtRange(msAt(i, from), msAt(i, to))}</span>
              </div>
            {/if}
            {#if d === store.today}<div class="kn" style:top="{(hoursOf(now) / 24) * 100}%" aria-hidden="true"></div>{/if}
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .kg{display:flex;flex-direction:column;min-height:0;flex:1;font-size:0.75rem;line-height:1.25;--gut:3.25rem;--gl:color-mix(in srgb,var(--ink) 9%,transparent)}
  .kg:focus{outline:none}
  .head{display:grid;grid-template-columns:var(--gut) repeat(var(--nd),minmax(0,1fr));flex:none;padding-right:var(--sbw,0)}
  .g0{border-bottom:1px solid var(--gl)}
  .kh{display:flex;align-items:baseline;gap:0.375rem;justify-content:center;padding:0 0 0.5rem;color:var(--muted);font-size:0.75rem;font-weight:600;border-bottom:1px solid var(--gl);border-radius:0}
  .kh b{font-size:1.25rem;font-weight:600;color:var(--ink);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
  .kh.today b{background:var(--today);color:#fff;border-radius:99px;min-width:2rem;height:2rem;display:inline-grid;place-items:center;padding:0 0.25rem}
  .kh.today span{color:var(--today)}
  /* narrow columns (a week beside the detail pane): weekday above the number, both smaller */
  .kh{container-type:inline-size;min-width:0}
  .khi{display:flex;align-items:baseline;gap:0.375rem;justify-content:center}
  @container (max-width:4.5rem){
    .khi{flex-direction:column;align-items:center;gap:0.125rem}
    .kh b{font-size:1rem}
    .kh.today b{min-width:1.625rem;height:1.625rem}
  }
  .adl{font-size:0.65625rem;color:var(--muted);text-align:right;padding:0.375rem 0.375rem 0 0}
  .ad{grid-column:2 / -1;display:grid;grid-template-columns:repeat(var(--nd),minmax(0,1fr));grid-template-rows:repeat(var(--lanes),1.5rem);gap:2px 0;border-bottom:1px solid var(--gl);padding:0.25rem 0;min-height:2.125rem;position:relative}
  .adc{grid-row:1 / -1;border-left:1px solid var(--gl);margin:-0.25rem 0;user-select:none}
  .adc.picked{background:color-mix(in srgb,var(--accent) 14%,transparent)}
  .kad{position:relative;z-index:1;margin:0 3px;display:flex;align-items:center;height:1.375rem;padding:0 0.4375rem;border-radius:5px;background:color-mix(in srgb,var(--ec) 20%,var(--bg));color:color-mix(in srgb,var(--ec) 70%,var(--evk));font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:0.71875rem;min-width:0}
  .kat{position:relative;z-index:1;margin:0 3px;height:1.375rem;min-width:0;container-type:inline-size}
  .ktk{position:absolute;height:1.25rem;z-index:2;container-type:inline-size}
  .scroll{overflow-y:auto;flex:1;min-height:0;scrollbar-gutter:stable}
  .body{display:grid;grid-template-columns:var(--gut) 1fr;position:relative}
  .kt{position:relative;height:calc(24 * 3.25rem)}
  .kt span{position:absolute;right:0.5rem;font-size:0.65625rem;color:var(--muted);transform:translateY(-50%);font-variant-numeric:tabular-nums}
  .cols{display:grid;grid-template-columns:repeat(var(--nd),minmax(0,1fr));height:calc(24 * 3.25rem);touch-action:pan-y;user-select:none}
  .kd{position:relative;border-left:1px solid var(--gl);background:repeating-linear-gradient(to bottom,var(--gl) 0 1px,transparent 1px 3.25rem)}
  .kd.today{background-color:color-mix(in srgb,var(--today) 3%,transparent)}
  .ke{position:absolute;border-radius:6px;padding:0.1875rem 0.375rem;background:color-mix(in srgb,var(--ec) 16%,var(--bg));color:color-mix(in srgb,var(--ec) 66%,var(--evk));border-left:3px solid var(--ec);overflow:hidden;display:flex;flex-direction:column;z-index:2;text-align:left;cursor:default;
    transition:box-shadow 120ms var(--ease-out),transform 120ms var(--ease-out)}
  .ke b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .km{opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
  .ke.one{flex-direction:row;gap:0.375rem;align-items:center;padding-top:0;padding-bottom:0}
  .kic{position:absolute;right:0.25rem;top:0.1875rem;display:flex;gap:3px;opacity:.75}
  .ke.one .kic{top:50%;transform:translateY(-50%)}
  .ke.sel,.kad.sel{background:var(--ec);color:#fff;box-shadow:0 4px 14px color-mix(in srgb,var(--ec) 40%,transparent)}
  .ke.busy,.kad.busy{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--ec) 14%,var(--bg)) 0 6px,color-mix(in srgb,var(--ec) 6%,var(--bg)) 6px 12px)}
  .ke.tent{border-left-style:dashed}
  .ke.free{background:color-mix(in srgb,var(--ec) 7%,var(--bg))}
  /* lifted while dragged, settles back on drop (D-102) */
  .ke.lift{transform:scale(1.02);box-shadow:0 8px 24px rgba(0,0,0,.14);opacity:.55}
  .ke.waiting{background:transparent;color:var(--muted);border:1.5px dashed var(--ec);border-left-width:3px}
  .ke.ghost,.ke.draft{pointer-events:none;background:color-mix(in srgb,var(--ec) 14%,var(--bg));border:1.5px dashed var(--ec);border-left:3px solid var(--ec);box-shadow:0 8px 24px rgba(0,0,0,.12);left:1px;width:calc(100% - 4px);z-index:3}
  .ke.draft{border-style:solid;background:color-mix(in srgb,var(--ec) 22%,var(--bg))}
  .grip{position:absolute;left:0;right:0;bottom:0;height:6px;cursor:ns-resize}
  @media (hover:hover) and (pointer:fine){.grip:hover{background:color-mix(in srgb,var(--ec) 30%,transparent)}}
  .ktv{position:absolute;border-radius:6px 6px 0 0;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--ec) 18%,transparent) 0 4px,transparent 4px 8px);color:color-mix(in srgb,var(--ec) 70%,var(--evk));font-size:0.625rem;display:flex;align-items:flex-start;gap:3px;padding:2px 0.375rem;pointer-events:none;overflow:hidden;z-index:1}
  .kn{position:absolute;left:-1px;right:0;height:2px;background:var(--today);z-index:4;pointer-events:none}
  .kn::before{content:"";position:absolute;left:-5px;top:-4px;width:10px;height:10px;border-radius:50%;background:var(--today)}
  @media (prefers-reduced-motion:reduce){.ke.lift{transform:none}}
  /* print (D-099): the whole day on one page, hours closer together; positions are in percent, so only the height changes */
  @media print{
    .scroll{overflow:visible}
    .ke{break-inside:avoid}
    .kt,.cols{height:calc(24 * 1.625rem)}
    .kd{background:repeating-linear-gradient(to bottom,var(--gl) 0 1px,transparent 1px 1.625rem)}
    .kn{display:none}
    .kg{break-inside:avoid}
  }
</style>
