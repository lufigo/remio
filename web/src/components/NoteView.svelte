<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { api } from "../lib/api";
  import { notes } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  const own = $derived(notes.current);
  const sharedNote = $derived(notes.currentShared);
  const note = $derived(own ?? sharedNote);
  const coll = $derived(own ? notes.collectionOf(own) : null);
  const mayEdit = $derived(notes.access.edit);
  const path = $derived.by(() => {
    const out: string[] = [];
    for (let n = own ? notes.node(own.parent_id) : null, guard = 0; n && guard < 50; n = notes.node(n.parent_id), guard++) out.unshift(n.title || t("untitled"));
    return out;
  });
  const crumbs = $derived(coll ? [coll.name, ...path, note?.title || t("untitled")] : [t("sharedBy", sharedNote?.shared_by ?? ""), note?.title || t("untitled")]);
  let live = $state<{ synced: boolean; saving: boolean; peers: { name: string; color: string }[] }>({ synced: false, saving: false, peers: [] });
  $effect(() => { void note?.id; live = { synced: false, saving: false, peers: [] }; });
  const statusText = $derived(!mayEdit ? t("readOnly") : !live.synced ? t("editorConnecting") : live.saving ? t("saving") : t("saved"));
  let ydoc = $state<{ id: string; doc: import("yjs").Doc } | null>(null);
  const canDefine = $derived(!!own && notes.access.tree);
  let people = $state<{ user_id: string; display_name: string }[]>([]);
  $effect(() => {
    const c = own?.collection_id;
    people = [];
    if (c) void api<typeof people>(`/notes/collections/${c}/members`).then((r) => { if (own?.collection_id === c) people = r; }).catch(() => {});
  });
  const has = (s: string, q: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  // tasks made from lines: the user's own tasks are live from the store, the others show done or not as the server reports it (D-058)
  let taskInfo = $state<Record<string, boolean>>({});
  const listeners = new Set<() => void>();
  $effect(() => {
    const id = note?.id;
    void notes.rev;
    if (id) void api<{ task_id: string; done: boolean }[]>(`/notes/nodes/${id}/tasks`).then((r) => { if (note?.id === id) taskInfo = Object.fromEntries(r.map((x) => [x.task_id, x.done])); }).catch(() => {});
  });
  $effect(() => { void store.tasks; void taskInfo; for (const f of listeners) f(); });
  let pickTask = $state<{ text: string; apply: (taskId: string) => void } | null>(null);
  const askTask = (text: string, apply: (taskId: string) => void) => { if (!text) store.flash(t("taskNeedsText")); else pickTask = { text, apply }; };
  function makeTask(listId: string) {
    const p = pickTask;
    pickTask = null;
    if (!p) return;
    p.apply(store.addTask(listId, p.text.slice(0, 500)));
    store.flash(t("taskCreated"));
  }
  const links: import("./notes/extensions").LinkHooks = {
    task: (id) => { const x = store.tasks.find((q) => q.id === id); return x ? { title: x.title, done: !!x.completedAt } : id in taskInfo ? { title: null, done: taskInfo[id]! } : null; },
    toggle: (id) => { const x = store.tasks.find((q) => q.id === id); if (x) store.toggleDone(x); },
    watch: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    title: (id) => notes.node(id)?.title || null,
    open: (id) => store.go({ kind: "notes", id }),
    notes: (q) => notes.nodes.filter((n) => n.kind === "note" && n.collection_id === own?.collection_id && n.id !== own?.id && has(n.title, q)).slice(0, 8).map((n) => ({ id: n.id, title: n.title })),
    people: (q) => people.filter((p) => has(p.display_name, q)).slice(0, 8).map((p) => ({ id: p.user_id, name: p.display_name })),
  };
  // the history pane follows the open note
  $effect(() => {
    if (notes.historyId && notes.historyId !== note?.id) notes.historyId = null;
    if (notes.commentsId && notes.commentsId !== note?.id) notes.commentsId = null;
  });
  $effect(() => {
    const id = note?.id;
    void notes.rev;
    if (id) void notes.loadComments(id); else notes.comments = [];
  });
  const anchors = $derived(notes.comments.filter((c) => !c.parent_id).map((c) => ({ id: c.id, anchor: c.anchor, resolved: !!c.resolved_at })));
  const focusEnd = () => document.querySelector<HTMLElement>(".ProseMirror")?.focus();
  // a note that was just created has no title yet: start there
  const focusIfEmpty = (el: HTMLInputElement) => { if (!el.value && !el.readOnly) el.focus(); };
</script>

<section class="main">
  {#if note}
    <div class="bar">
      <nav class="crumbs" aria-label={t("breadcrumb")}>
        {#each crumbs as c, i (i)}{#if i}<Icon name="chev" size={14} />{/if}{#if i === crumbs.length - 1}<b>{c}</b>{:else}<span>{c}</span>{/if}{/each}
      </nav>
      <span class="acts">
        <span class="st" role="status"><i class="led" class:off={!live.synced} class:busy={live.synced && live.saving}></i>{statusText}</span>
        {#if live.peers.length}
          {@const p = live.peers[0]!}
          <span class="pres" title={live.peers.map((x) => x.name).join(", ")}><i class="av" style:background={p.color || "#8e8e93"}>{(p.name.trim()[0] ?? "?").toUpperCase()}</i>{p.name}{#if live.peers.length > 1}<span class="more">+{live.peers.length - 1}</span>{/if}</span>
        {/if}
        {#if notes.access.edit}<button class="btn sm" onclick={() => notes.openHistory(note.id)}>{t("history")}</button>{/if}
        <button class="btn sm" onclick={() => notes.openComments(note.id)}>{t("comments")}{#if notes.comments.some((c) => !c.parent_id && !c.resolved_at)} ({notes.comments.filter((c) => !c.parent_id && !c.resolved_at).length}){/if}</button>
        {#if own && notes.access.tree}<button class="btn sm" onclick={() => notes.openShare({ kind: "note", id: note.id })}><Icon name="share" size={16} />{t("share")}</button>{/if}
      </span>
    </div>
    <div class="page">
    {#key `${note.id}:${mayEdit}`}
      <input class="title" value={note.title} placeholder={t("untitled")} aria-label={t("untitled")} maxlength="500" readonly={!notes.access.tree}
        {@attach focusIfEmpty}
        oninput={(e) => notes.setTitle(note.id, e.currentTarget.value)}
        onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusEnd(); } }} />
      {#await Promise.all([import("./notes/Editor.svelte"), import("./notes/PropsPanel.svelte")]) then [{ default: Editor }, { default: PropsPanel }]}
        {#if ydoc?.id === note.id}
          <PropsPanel doc={ydoc.doc} noteId={note.id} editable={mayEdit} {canDefine} collectionId={own?.collection_id ?? null} />
        {/if}
        <Editor name={note.id} user={store.me?.display_name ?? ""} editable={mayEdit} ondoc={(d) => (ydoc = { id: note.id, doc: d })} links={own ? links : undefined}
          {anchors} ontask={askTask} onstate={(s) => (live = s)} oneditor={(e) => (notes.editor = e)} onthread={(id) => { notes.activeThread = id; notes.openComments(note.id); }} />
      {/await}
    {/key}
    </div>
  {:else if notes.loaded}
    <p class="hint">{notes.collections.length ? t("notesPick") : t("notesNone")}</p>
  {/if}
  {#if pickTask}
    <div class="back" role="presentation" onclick={() => (pickTask = null)} onkeydown={(e) => { if (e.key === "Escape") pickTask = null; }}>
      <div class="card" role="dialog" aria-label={t("taskPickTitle")} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
        <h2>{t("taskPickTitle")}</h2>
        <p class="what">{pickTask.text}</p>
        {#each store.lists as l (l.id)}<button class="pl" onclick={() => makeTask(l.id)}>{l.name}</button>{:else}<p class="hint">{t("taskNoLists")}</p>{/each}
        <button class="btn sm" onclick={() => (pickTask = null)}>{t("cancel")}</button>
      </div>
    </div>
  {/if}
</section>

<style>
  .main{overflow:auto;min-height:0;display:flex;flex-direction:column;width:100%}
  .bar{display:flex;justify-content:space-between;align-items:center;gap:0.75rem;min-height:3.5rem;padding:0 1.5rem;border-bottom:1px solid var(--line);flex:none;position:sticky;top:0;background:var(--bg);z-index:2}
  .acts{display:flex;gap:0.5rem;align-items:center}
  .acts :global(.btn){display:inline-flex;align-items:center;gap:0.375rem}
  .crumbs{display:flex;align-items:center;gap:0.375rem;font-size:0.8125rem;color:var(--muted);white-space:nowrap;overflow:hidden;min-width:0}
  .crumbs b{color:var(--ink);font-weight:600;overflow:hidden;text-overflow:ellipsis}
  .crumbs span{overflow:hidden;text-overflow:ellipsis}
  .st{display:flex;align-items:center;gap:0.375rem;font-size:0.75rem;color:var(--muted);margin-right:0.25rem}
  .led{width:7px;height:7px;border-radius:50%;background:var(--green);transition:background-color 160ms var(--ease-out)}
  .led.off{background:var(--orange)}.led.busy{background:var(--muted)}
  .pres{display:flex;align-items:center;gap:0.375rem;background:var(--fill);border-radius:99px;padding:0.1875rem 0.625rem 0.1875rem 0.1875rem;font-size:0.75rem;font-weight:600}
  .av{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;color:#fff;font-size:0.625rem;font-style:normal}
  .more{color:var(--muted);font-weight:500}
  @media (max-width:47.9375rem){.st{display:none}}
  .page{width:100%;max-width:47.5rem;margin:0 auto;padding:2.5rem 2rem 3.75rem;display:flex;flex-direction:column;gap:0.5rem;position:relative}
  .title{border:0;background:none;padding:0.25rem 0;font-size:2.5rem;line-height:1.12;font-weight:800;letter-spacing:-.03em;width:100%}
  .title::placeholder{color:var(--check)}
  .back{position:fixed;inset:0;background:rgba(0,0,0,.3);display:grid;place-items:center;z-index:30}
  .card{background:var(--bg);border-radius:16px;padding:1.25rem;display:grid;gap:0.5rem;min-width:18rem;max-width:26rem;max-height:80vh;overflow:auto}
  .card h2{font-size:1rem;margin:0}
  .what{margin:0;color:var(--muted);font-size:0.875rem;overflow-wrap:anywhere}
  .pl{padding:0.5rem 0.75rem;border-radius:9px;background:var(--fill);font-weight:600}
  .hint{color:var(--muted);margin-top:3rem;text-align:center}
  @media (max-width:47.9375rem){.bar{padding:0 0.75rem 0 3.5rem}.page{padding:1.25rem 1.125rem 2.5rem}.title{font-size:1.875rem}}
</style>
