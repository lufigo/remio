<script lang="ts">
  import { onMount, tick } from "svelte";
  import { t } from "../lib/i18n.svelte";
  import { fold, highlight } from "../lib/notes-tree";
  import { notes, type Hit } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  type Row = { kind: "task" | "note"; id: string; title: string; where: string; snippet: string; done: boolean; listId?: string };
  let q = $state("");
  let noteHits = $state<Hit[]>([]);
  let sel = $state(0);
  let asked = $state(false);
  let input: HTMLInputElement | undefined = $state();
  let timer: ReturnType<typeof setTimeout>;
  let seq = 0;
  const close = () => (store.globalSearch = false);

  // tasks are all on the device already, so they match instantly; notes live on the server and arrive after a short pause
  const taskRows = $derived.by((): Row[] => {
    const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!words.length) return [];
    const starts = (s: string) => { const f = fold(s); return words.every((w) => f.startsWith(w) || f.includes(` ${w}`)); };
    return store.tasks.filter((x) => starts(`${x.title} ${x.notes}`))
      .sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt)).slice(0, 8)
      .map((x) => ({ kind: "task", id: x.id, title: x.title, where: store.lists.find((l) => l.id === x.listId)?.name ?? "", snippet: "", done: !!x.completedAt, listId: x.listId }));
  });
  const rows = $derived<Row[]>([...taskRows, ...noteHits.map((h): Row => ({ kind: "note", id: h.id, title: h.name, where: h.collection_name, snippet: h.snippet, done: false }))]);

  onMount(() => { void tick().then(() => input?.focus()); return () => clearTimeout(timer); });
  function typed() {
    clearTimeout(timer);
    const mine = ++seq, query = q.trim();
    sel = 0;
    if (!query) { noteHits = []; asked = false; return; }
    timer = setTimeout(async () => {
      const r = await notes.search(query).catch(() => []);
      if (mine !== seq) return; // a later keystroke already asked again
      noteHits = r; asked = true;
    }, 150);
  }
  function open(r: Row) {
    close();
    if (r.kind === "note") return notes.go(r.id);
    const target = `#/list/${r.listId}`;
    if (location.hash === target) store.selectedId = r.id;
    else { store.go({ kind: "list", id: r.listId! }); addEventListener("hashchange", () => { store.selectedId = r.id; }, { once: true }); } // the store clears the selection on hashchange, so select afterwards
  }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); sel = (sel + 1) % rows.length; }
    else if (e.key === "ArrowUp" && rows.length) { e.preventDefault(); sel = (sel - 1 + rows.length) % rows.length; }
    else if (e.key === "Enter" && rows[sel]) { e.preventDefault(); open(rows[sel]!); }
  }
</script>

{#snippet mark(text: string)}{#each highlight(text, q) as p}{#if p.hit}<mark>{p.text}</mark>{:else}{p.text}{/if}{/each}{/snippet}
{#snippet group(kind: "task" | "note")}
  {#if rows.some((r) => r.kind === kind)}
    <h3>{t(kind === "task" ? "mod_tasks" : "mod_notes")}</h3>
    {#each rows as r, i (r.kind + r.id)}
      {#if r.kind === kind}
        <button class="hit" class:sel={i === sel} role="option" aria-selected={i === sel} onmouseenter={() => (sel = i)} onclick={() => open(r)}>
          <Icon name={kind === "task" ? (r.done ? "done" : "check") : "file"} size={18} />
          <span><b class:done={r.done}>{@render mark(r.title)}</b><span class="path"><Icon name="folder" size={14} />{r.where}</span>{#if r.snippet}<small>{@render mark(r.snippet)}</small>{/if}</span>
        </button>
      {/if}
    {/each}
  {/if}
{/snippet}

<div class="fade" role="presentation" onpointerdown={close}></div>
<div class="box" role="dialog" aria-modal="true" aria-label={t("search")}>
  <label class="in"><Icon name="search" size={20} />
    <input bind:this={input} bind:value={q} oninput={typed} onkeydown={key} placeholder={t("g_searchPh")} maxlength="100" autocomplete="off" role="combobox" aria-expanded={rows.length > 0} aria-controls="g-hits" />
    <kbd>Esc</kbd>
  </label>
  <div id="g-hits" role="listbox">
    {@render group("task")}
    {@render group("note")}
    {#if q.trim() && asked && !rows.length}<p class="none">{t("n_searchNone")}</p>{/if}
  </div>
  <div class="ft"><span>↑↓ · ↵ · Esc</span><span class="r">{t("n_searchHint")}</span></div>
</div>

<style>
  /* opened by ⌘K, often: only a quick fade and a 2% settle, no travel */
  .fade{position:fixed;inset:0;background:rgba(28,28,30,.3);z-index:20;transition:opacity 120ms var(--ease-out)}
  .box{position:fixed;z-index:21;left:50%;top:max(1rem,8vh);transform:translateX(-50%);width:min(40rem,calc(100vw - 2rem));background:var(--bg);border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.28);overflow:hidden;display:flex;flex-direction:column;max-height:80vh;transition:opacity 120ms var(--ease-out),transform 120ms var(--ease-out)}
  @starting-style{.fade{opacity:0}.box{opacity:0;transform:translateX(-50%) scale(.98)}}
  @media (prefers-reduced-motion:reduce){@starting-style{.box{transform:translateX(-50%)}}}
  .in{display:flex;align-items:center;gap:0.625rem;padding:0.875rem 1.125rem;border-bottom:1px solid var(--line);font-size:1.0625rem}
  .in :global(.i){color:var(--muted)}
  .in input{flex:1;min-width:0;border:0;background:none;outline:none;font:inherit}
  kbd{font:inherit;font-size:0.6875rem;background:var(--fill);border-radius:5px;padding:2px 7px;color:var(--muted)}
  #g-hits{overflow:auto;min-height:0}
  h3{margin:0;padding:0.625rem 1.125rem 0.25rem;font-size:0.6875rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
  .hit{display:flex;gap:0.75rem;align-items:flex-start;width:100%;text-align:left;padding:0.5rem 1.125rem}
  .hit.sel{background:color-mix(in srgb,var(--accent) 11%,transparent)}
  .hit > :global(.i){color:var(--muted);margin-top:2px}
  .hit span{display:grid;gap:2px;min-width:0}
  .hit b{font-weight:600}
  .hit b.done{color:var(--muted);text-decoration:line-through}
  .hit .path{display:flex;align-items:center;gap:0.25rem;font-size:0.75rem;color:var(--muted)}
  small{color:var(--muted);font-size:0.8125rem;line-height:1.45}
  mark{background:#ffe9a8;color:inherit;border-radius:3px;padding:0 1px}
  :global([data-theme="dark"]) mark{background:#6b5a1d}
  .none{padding:1rem 1.125rem;color:var(--muted);margin:0}
  .ft{display:flex;gap:1rem;padding:0.625rem 1.125rem;border-top:1px solid var(--line);font-size:0.75rem;color:var(--muted);background:var(--side)}
  .r{margin-left:auto}
  @media (max-width:760px){.ft .r{display:none}}
</style>
