<script lang="ts">
  import { tick } from "svelte";
  import { api } from "../lib/api";
  import { t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  // A command palette: opened from the keyboard many times a day, so it appears and goes away instantly (no enter or exit motion).
  type Hit = { key: string; kind: "task" | "note"; title: string; sub: string; done?: boolean; go: () => void };
  type NoteHit = { id: string; title: string; snippet?: string; collection_id: string };

  let q = $state("");
  let noteHits = $state<NoteHit[]>([]);
  let at = $state(0);
  let input: HTMLInputElement | undefined = $state();
  let seq = 0, timer: ReturnType<typeof setTimeout>;

  const close = () => { store.globalSearch = false; };
  $effect(() => { if (store.globalSearch) { q = ""; noteHits = []; at = 0; void tick().then(() => input?.focus()); } });

  const taskHits = $derived.by((): Hit[] => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const list = (id: string) => store.lists.find((l) => l.id === id)?.name ?? "";
    return store.tasks.filter((x) => x.title.toLowerCase().includes(s) || x.notes.toLowerCase().includes(s))
      .sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt)).slice(0, 6)
      .map((x) => ({ key: `t${x.id}`, kind: "task", title: x.title, sub: list(x.listId), done: !!x.completedAt, go: () => { store.go({ kind: "list", id: x.listId }); store.selectedId = x.id; } }));
  });
  const noteRows = $derived<Hit[]>(noteHits.map((n) => ({ key: `n${n.id}`, kind: "note", title: n.title || t("untitled"), sub: n.snippet ?? "", go: () => store.go({ kind: "notes", id: n.id }) })));
  const hits = $derived([...taskHits, ...noteRows]);

  function type(v: string) {
    q = v; at = 0;
    clearTimeout(timer);
    const mine = ++seq;
    if (!v.trim()) { noteHits = []; return; }
    timer = setTimeout(async () => {
      try { const r = await api<NoteHit[]>(`/notes/search?q=${encodeURIComponent(v.trim())}`); if (mine === seq) noteHits = r.slice(0, 8); } catch { if (mine === seq) noteHits = []; }
    }, 200);
  }
  function open(h: Hit | undefined) { if (!h) return; close(); h.go(); }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); at = hits.length ? (at + 1) % hits.length : 0; }
    else if (e.key === "ArrowUp") { e.preventDefault(); at = hits.length ? (at - 1 + hits.length) % hits.length : 0; }
    else if (e.key === "Enter") { e.preventDefault(); open(hits[at]); }
  }
  $effect(() => { void at; document.querySelector(".gs .sel")?.scrollIntoView({ block: "nearest" }); });
</script>

{#if store.globalSearch}
  <div class="gs-back" role="presentation" onpointerdown={close}></div>
  <div class="gs" role="dialog" aria-modal="true" aria-label={t("globalSearch")}>
    <div class="in"><Icon name="search" size={18} />
      <input bind:this={input} value={q} oninput={(e) => type(e.currentTarget.value)} onkeydown={key} placeholder={t("globalSearchPh")} aria-label={t("globalSearch")} maxlength="200"
        role="combobox" aria-expanded={hits.length > 0} aria-controls="gs-list" autocomplete="off" />
      <kbd>esc</kbd>
    </div>
    <ul id="gs-list" role="listbox">
      {#each hits as h, n (h.key)}
        {#if n === 0 || hits[n - 1]!.kind !== h.kind}<li class="gh" role="presentation">{h.kind === "task" ? t("modTasks") : t("modNotes")}</li>{/if}
        <li role="option" aria-selected={n === at} class:sel={n === at} onpointermove={() => (at = n)} onpointerdown={(e) => { e.preventDefault(); open(h); }}>
          <Icon name={h.kind === "task" ? (h.done ? "done" : "check") : "file"} size={18} />
          <span class="tx"><b class:done={h.done}>{h.title}</b>{#if h.sub}<small>{h.sub}</small>{/if}</span>
        </li>
      {/each}
    </ul>
    {#if q.trim() && !hits.length}<p class="none">{t("notesNoHits")}</p>{/if}
  </div>
{/if}

<style>
  .gs-back{position:fixed;inset:0;background:rgba(28,28,30,.28);z-index:40}
  .gs{position:fixed;z-index:41;left:50%;top:max(3rem,12vh);transform:translateX(-50%);width:min(40rem,calc(100vw - 1.5rem));background:var(--bg);border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.28),0 0 0 1px var(--line);overflow:hidden}
  .in{display:flex;align-items:center;gap:0.625rem;padding:0.875rem 1.125rem;font-size:1.0625rem;color:var(--muted)}
  .in input{flex:1;min-width:0;border:0;background:none;padding:0;outline:none;color:var(--ink);font-size:inherit}
  kbd{font:inherit;font-size:0.6875rem;background:var(--fill);border-radius:5px;padding:0.125rem 0.4375rem}
  ul{list-style:none;margin:0;padding:0;max-height:min(26rem,60vh);overflow:auto;border-top:1px solid var(--line)}
  ul:empty{display:none}
  .gh{font-size:0.6875rem;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--muted);padding:0.5rem 1.125rem 0.25rem}
  li[role=option]{display:flex;gap:0.75rem;align-items:flex-start;padding:0.5rem 1.125rem;cursor:pointer;color:var(--muted)}
  li.sel{background:var(--sel)}
  .tx{display:grid;min-width:0;color:var(--ink)}
  b{font-size:0.9375rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  b.done{color:var(--muted);text-decoration:line-through}
  small{color:var(--muted);font-size:0.8125rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .none{margin:0;padding:1rem 1.125rem;color:var(--muted);border-top:1px solid var(--line)}
</style>
