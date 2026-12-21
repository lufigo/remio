<script lang="ts">
  import { tick, type ComponentProps } from "svelte";
  import { api } from "../lib/api";
  import { fmtDayLong } from "../lib/calfmt";
  import { localMs, newEventFields, wallIn } from "../lib/calendar";
  import { isDeleted } from "../lib/merge";
  import { highlight, matches } from "../lib/highlight";
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  // A command palette: opened from the keyboard many times a day, so it appears and goes away instantly (no enter or exit motion).
  type Hit = { key: string; kind: "task" | "note" | "event" | "recent" | "action"; title: string; text: string; path: string[]; done?: boolean; icon?: ComponentProps<typeof Icon>["name"]; go: () => void };
  type NoteHit = { id: string; title: string; snippet?: string; collection_id: string };

  let q = $state("");
  let noteHits = $state<NoteHit[]>([]);
  let at = $state(0);
  let scope = $state<"all" | "here">("all");
  let input: HTMLInputElement | undefined = $state();
  let pending = $state(false);
  // recent searches stay on this device, per account
  const RECENT_MAX = 5;
  const recentKey = () => `remio.recent.${store.me?.id}`;
  let recent = $state<string[]>([]);
  const readRecent = (): string[] => { try { const r = JSON.parse(localStorage.getItem(recentKey()) ?? "[]"); return Array.isArray(r) ? r.filter((x) => typeof x === "string").slice(0, RECENT_MAX) : []; } catch { return []; } };
  function saveRecent(list: string[]) { recent = list; localStorage.setItem(recentKey(), JSON.stringify(list)); }
  let seq = 0, timer: ReturnType<typeof setTimeout>;

  // "here" is the collection of the open note, or the open task list
  const here = $derived.by(() => {
    const v = store.view;
    if (v.kind === "notes" && v.id) { const n = notes.node(v.id); return n ? { kind: "notes" as const, id: n.collection_id, label: t("scopeCollection") } : null; }
    if (v.kind === "list") return { kind: "tasks" as const, id: v.id, label: t("scopeList") };
    if (v.kind === "calendar") return { kind: "calendar" as const, id: "", label: t("scopeCalendar") };
    return null;
  });
  const close = () => { store.globalSearch = false; };
  $effect(() => { if (store.globalSearch) { q = ""; noteHits = []; pending = false; at = 0; scope = "all"; recent = readRecent(); notes.ensure(); void tick().then(() => input?.focus()); } });
  $effect(() => { if (!here) scope = "all"; });

  const pathOf = (n: NoteHit) => {
    const out: string[] = [notes.collections.find((c) => c.id === n.collection_id)?.name ?? ""];
    const chain: string[] = [];
    for (let p = notes.node(n.id)?.parent_id ?? null, g = 0; p && g < 50; p = notes.node(p)?.parent_id ?? null, g++) chain.unshift(notes.node(p)?.title || t("untitled"));
    return [...out, ...chain].filter(Boolean);
  };
  const taskHits = $derived.by((): Hit[] => {
    if (!q.trim() || (scope === "here" && here?.kind !== "tasks")) return [];
    const list = (id: string) => store.lists.find((l) => l.id === id)?.name ?? "";
    return store.tasks.filter((x) => (scope === "all" || x.listId === here?.id) && (matches(x.title, q) || matches(x.notes, q)))
      .sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt)).slice(0, 6)
      .map((x) => ({ key: `t${x.id}`, kind: "task", title: x.title, text: "", path: [list(x.listId)], done: !!x.completedAt, go: () => { store.go({ kind: "list", id: x.listId }); store.selectedId = x.id; } }));
  });
  const noteRows = $derived<Hit[]>(noteHits.filter((n) => scope === "all" || n.collection_id === here?.id).map((n) => ({ key: `n${n.id}`, kind: "note", title: n.title || t("untitled"), text: n.snippet ?? "", path: pathOf(n), go: () => store.go({ kind: "notes", id: n.id }) })));
  /** Events the user sees with content (not busy time), every series once, upcoming first (D-095); the web holds them all. */
  const eventHits = $derived.by((): Hit[] => {
    if (!q.trim() || (scope === "here" && here?.kind !== "calendar")) return [];
    const now = store.today;
    const out: { h: Hit; start: string }[] = [];
    for (const r of Object.values(store.recs.event)) {
      if (isDeleted(r) || r.busy || r.fields.series_id?.v) continue;
      const cal = store.calMap.get(r.list_id) ?? store.invitedAll.get(r.id)?.cal;
      const title = String(r.fields.title?.v ?? ""), place = String(r.fields.location?.v ?? ""), notes = String(r.fields.notes?.v ?? "");
      if (!cal || !(matches(title, q) || matches(place, q) || matches(notes, q))) continue;
      const start = String(r.fields.start?.v ?? "");
      const when = `${fmtDayLong(start.slice(0, 10))}${start.length > 10 ? ` ${start.slice(11, 16)}` : ""}${r.fields.rrule?.v ? ` · ${t("calRepeats")}` : ""}`;
      out.push({ start, h: { key: `e${r.id}`, kind: "event", title: title || t("untitled"), text: place, path: [cal.name, when],
        go: () => { store.go({ kind: "calendar", mode: "week", date: start.slice(0, 10) }); store.calSel = { id: r.id, rid: null }; } } });
    }
    // upcoming from the nearest, then the past from the latest
    out.sort((a, b) => { const fa = a.start >= now, fb = b.start >= now; return fa !== fb ? (fa ? -1 : 1) : fa ? (a.start < b.start ? -1 : 1) : (a.start < b.start ? 1 : -1); });
    return out.slice(0, 6).map((x) => x.h);
  });
  const hits = $derived(scope === "here" && here?.kind === "tasks" ? taskHits : scope === "here" && here?.kind === "calendar" ? eventHits
    : store.inCalendar ? [...eventHits, ...noteRows, ...taskHits] : [...noteRows, ...taskHits, ...eventHits]);

  /** No dead ends: with nothing found the query can become a task, an event or a note. */
  const actions = $derived.by((): Hit[] => {
    const title = q.trim();
    const out: Hit[] = [];
    const row = (key: string, icon: Hit["icon"], label: string, go: () => void) => out.push({ key, kind: "action", icon, title: label, text: "", path: [], go });
    if (scope === "here") row("all", "search", t("searchAll"), () => {});
    const list = store.lists.find((l) => store.view.kind === "list" && l.id === store.view.id) ?? store.lists[0];
    if (list) row("newtask", "check", t("searchNewTask", title), () => { const id = store.addTask(list.id, title); store.go({ kind: "list", id: list.id }, id); });
    const cal = store.defaultCalendar;
    if (cal) row("newevent", "cal", t("searchNewEvent", title), () => {
      // an hour from the next full hour today, like "New event" in the calendar
      const s = localMs(`${store.today}T${String(Math.min(23, new Date().getHours() + 1)).padStart(2, "0")}:00`);
      const id = store.createEvent(cal.id, newEventFields({ title, start: wallIn(s, null), end: wallIn(s + 3600000, null), allDay: false }));
      store.go({ kind: "calendar", mode: "day", date: store.today });
      store.calSel = { id, rid: null };
    });
    const colls = notes.collections.filter((c) => c.role !== "viewer");
    const coll = colls.find((c) => c.id === (here?.kind === "notes" ? here.id : null)) ?? colls[0];
    if (coll) row("newnote", "file", t("searchNewNote", title), () => notes.createNode(coll.id, null, "note", title));
    return out;
  });
  const recentRows = $derived<Hit[]>(recent.map((r) => ({ key: `r${r}`, kind: "recent", icon: "clock", title: r, text: "", path: [], go: () => {} })));
  const rows = $derived(!q.trim() ? recentRows : hits.length || pending ? hits : actions);
  const empty = $derived(!!q.trim() && !pending && !hits.length);
  const GROUP = { task: "modTasks", note: "modNotes", event: "scopeEvents", recent: "searchRecent" } as const;

  function type(v: string) {
    q = v; at = 0;
    clearTimeout(timer);
    const mine = ++seq;
    pending = !!v.trim(); // the old note results stay up until the new ones land
    if (!v.trim()) { noteHits = []; return; }
    timer = setTimeout(async () => {
      try { const r = await api<NoteHit[]>(`/notes/search?q=${encodeURIComponent(v.trim())}`); if (mine === seq) noteHits = r.slice(0, 8); } catch { if (mine === seq) noteHits = []; }
      if (mine === seq) pending = false;
    }, 200);
  }
  function open(h: Hit | undefined) {
    if (!h) return;
    if (h.kind === "recent") { type(h.title); input?.focus(); return; }
    if (h.key === "all") { scope = "all"; at = 0; input?.focus(); return; }
    saveRecent([q.trim(), ...recent.filter((r) => r !== q.trim())].slice(0, RECENT_MAX));
    close(); h.go();
  }
  function forget(title: string) { saveRecent(recent.filter((r) => r !== title)); at = 0; input?.focus(); }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (q) type(""); else close(); }
    else if (e.key === "Delete" && !q && rows[at]) { e.preventDefault(); forget(rows[at]!.title); }
    else if (e.key === "ArrowDown") { e.preventDefault(); at = rows.length ? (at + 1) % rows.length : 0; }
    else if (e.key === "ArrowUp") { e.preventDefault(); at = rows.length ? (at - 1 + rows.length) % rows.length : 0; }
    else if (e.key === "Enter") { e.preventDefault(); open(rows[at]); }
    else if (e.key === "Tab" && here) { e.preventDefault(); scope = scope === "all" ? "here" : "all"; at = 0; }
  }
  $effect(() => { void at; document.querySelector(".gs .sel")?.scrollIntoView({ block: "nearest" }); });
</script>

{#snippet marked(text: string)}{#each highlight(text, q) as p, i (i)}{#if p.mark}<mark>{p.text}</mark>{:else}{p.text}{/if}{/each}{/snippet}

{#if store.globalSearch}
  <div class="gs-back" role="presentation" onpointerdown={close}></div>
  <div class="gs" role="dialog" aria-modal="true" aria-label={t("globalSearch")}>
    <div class="in"><Icon name="search" size={18} />
      <input bind:this={input} value={q} oninput={(e) => type(e.currentTarget.value)} onkeydown={key} placeholder={t("globalSearchPh")} aria-label={t("globalSearch")} maxlength="200"
        role="combobox" aria-expanded={rows.length > 0} aria-controls="gs-list" autocomplete="off" />
      {#if q}<button class="clear" aria-label={t("searchClear")} title={t("searchClear")} onclick={() => { type(""); input?.focus(); }}><Icon name="x" size={16} /></button>{/if}
      <kbd>esc</kbd>
    </div>
    <div class="chips" role="group" aria-label={t("scope")}>
      <button class:on={scope === "all"} aria-pressed={scope === "all"} onclick={() => { scope = "all"; at = 0; input?.focus(); }}>{t("scopeAll")}</button>
      {#if here}<button class:on={scope === "here"} aria-pressed={scope === "here"} onclick={() => { scope = "here"; at = 0; input?.focus(); }}>{here.label}</button>{/if}
    </div>
    {#if empty}<p class="none">{t("notesNoHits")}</p>{/if}
    <ul id="gs-list" role="listbox">
      {#each rows as h, n (h.key)}
        {#if h.kind !== "action" && h.kind !== rows[n - 1]?.kind}<li class="grp" role="presentation">{t(GROUP[h.kind])}</li>{/if}
        <li role="option" aria-selected={n === at} class:sel={n === at} onpointermove={() => (at = n)} onpointerdown={(e) => { e.preventDefault(); open(h); }}>
          <Icon name={h.icon ?? (h.kind === "task" ? (h.done ? "done" : "check") : h.kind === "event" ? "cal" : "file")} size={18} />
          <span class="tx">
            <b class:done={h.done}>{#if h.kind === "action" || h.kind === "recent"}{h.title}{:else}{@render marked(h.title)}{/if}</b>
            {#if h.text}<small>{@render marked(h.text)}</small>{/if}
            {#if h.path.length}<span class="pth">{#each h.path as p, i (i)}{#if i}<Icon name="chev" size={12} />{/if}{p}{/each}</span>{/if}
          </span>
          {#if h.kind === "recent"}<button class="forget" tabindex="-1" aria-label={`${t("searchForget")}: ${h.title}`} title={t("searchForget")} onpointerdown={(e) => { e.preventDefault(); e.stopPropagation(); forget(h.title); }}><Icon name="x" size={14} /></button>{/if}
        </li>
      {/each}
    </ul>
    <div class="ft"><span>↑↓ {t("hintSelect")}</span><span>↵ {t("hintOpen")}</span>{#if here}<span>⇥ {t("hintScope")}</span>{/if}<span class="grow">{t("searchPrefix")}</span></div>
  </div>
{/if}

<style>
  .gs-back{position:fixed;inset:0;background:rgba(28,28,30,.28);z-index:40}
  .gs{position:fixed;z-index:41;left:50%;top:max(3rem,10vh);transform:translateX(-50%);width:min(40rem,calc(100vw - 1.5rem));background:var(--bg);border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.28),0 0 0 1px var(--line);overflow:hidden}
  .in{display:flex;align-items:center;gap:0.625rem;padding:0.875rem 1.125rem;font-size:1.0625rem;color:var(--muted);border-bottom:1px solid var(--line)}
  .in input{flex:1;min-width:0;border:0;background:none;padding:0;outline:none;color:var(--ink);font-size:inherit}
  kbd{font:inherit;font-size:0.6875rem;background:var(--fill);border-radius:5px;padding:0.125rem 0.4375rem}
  .chips{display:flex;gap:0.375rem;padding:0.625rem 1.125rem 0.75rem}
  .chips button{font-size:0.8125rem;font-weight:600;padding:0.25rem 0.6875rem;border-radius:99px;background:var(--fill);color:var(--ink)}
  .chips button.on{background:var(--ink);color:var(--bg)}
  ul{list-style:none;margin:0;padding:0.25rem 0;max-height:min(26rem,56vh);overflow:auto}
  ul:empty{display:none}
  .grp{font-size:0.6875rem;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;padding:0.5rem 1.125rem 0.25rem}
  .clear,.forget{display:grid;place-items:center;width:1.5rem;height:1.5rem;border-radius:99px;color:var(--muted);flex:none}
  .forget{margin-left:auto}
  @media (pointer:coarse){.clear,.forget{width:2.75rem;height:2.75rem;margin-block:-0.625rem}}
  li[role=option]{display:flex;gap:0.75rem;align-items:flex-start;padding:0.625rem 1.125rem;cursor:pointer;color:var(--muted)}
  li[role=option] > :global(.i){margin-top:0.125rem}
  li.sel{background:var(--sel)}
  .tx{display:grid;min-width:0;color:var(--ink)}
  b{font-size:0.9375rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  b.done{color:var(--muted);text-decoration:line-through}
  mark{background:color-mix(in srgb,var(--orange) 30%,transparent);color:inherit;border-radius:3px;padding:0 1px}
  small{color:var(--muted);font-size:0.8125rem;line-height:1.45;margin-top:0.125rem;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
  .pth{display:flex;align-items:center;gap:0.25rem;font-size:0.75rem;color:var(--muted);margin-top:0.1875rem;min-width:0;overflow:hidden;white-space:nowrap}
  .none{margin:0;padding:0.5rem 1.125rem;color:var(--muted)}
  .ft{display:flex;gap:1rem;padding:0.625rem 1.125rem;border-top:1px solid var(--line);font-size:0.75rem;color:var(--muted);background:var(--side)}
  .grow{margin-left:auto}
  @media (max-width:47.9375rem){.grow{display:none}}
</style>
