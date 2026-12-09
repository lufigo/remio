<script lang="ts">
  import { api } from "../lib/api";
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";
  import { uuid7 } from "../lib/uuid";
  import { store } from "../lib/store.svelte";
  import type { selectionAnchor as SelectionAnchor } from "./notes/extensions";

  const noteId = $derived(notes.commentsId);
  let draft = $state("");
  let replies = $state<Record<string, string>>({});
  let showDone = $state(false);
  let sel = $state<ReturnType<typeof SelectionAnchor>>(null);
  const code = (e: unknown) => (e as { code?: string }).code;

  // the pane offers to comment on the selected text, so it follows the editor's selection
  $effect(() => {
    const e = notes.editor;
    if (!e) { sel = null; return; }
    let off = () => {};
    // the editor code is its own chunk: loaded when a pane that needs it opens
    void import("./notes/extensions").then(({ selectionAnchor }) => {
      const upd = () => { sel = selectionAnchor(e); };
      e.on("selectionUpdate", upd);
      upd();
      off = () => e.off("selectionUpdate", upd);
    });
    return () => off();
  });

  const threads = $derived(notes.comments.filter((c) => !c.parent_id && (showDone || !c.resolved_at)));
  const doneCount = $derived(notes.comments.filter((c) => !c.parent_id && c.resolved_at).length);
  const repliesOf = (id: string) => notes.comments.filter((c) => c.parent_id === id);
  const mine = (authorId: string | null) => authorId !== null && authorId === store.me?.id;
  const mayEdit = $derived(notes.access.edit);
  const owner = $derived((notes.current && notes.collectionOf(notes.current)?.role) === "owner");
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  async function send(parent: string | null, body: string) {
    const text = body.trim();
    if (!noteId || !text) return;
    const a = parent ? null : sel;
    try {
      await api(`/notes/nodes/${noteId}/comments`, { method: "POST", body: { id: uuid7(), body: text, ...(parent ? { parent_id: parent } : {}), ...(a ? { anchor: { from: a.from, to: a.to }, quote: a.quote } : {}) } });
    } catch (e) { store.flash(code(e) === "limit" ? t("commentLimit") : t("errGeneric")); return; }
    if (parent) replies[parent] = ""; else draft = "";
    await notes.loadComments(noteId);
  }
  async function change(method: "PATCH" | "DELETE", id: string, body?: object) {
    try { await api(`/notes/comments/${id}`, { method, body }); } catch { store.flash(t("errGeneric")); }
    if (noteId) await notes.loadComments(noteId);
  }
</script>

<aside class="detail" aria-label={t("commentsTitle")}>
  <div class="top"><span class="muted">{t("commentsTitle")}</span><button class="btn sm" onclick={() => (notes.commentsId = null)}>{t("close")}</button></div>
  <form class="compose" onsubmit={(e) => { e.preventDefault(); void send(null, draft); }}>
    <p class="muted on">{sel ? `${t("commentOnSelection")}: „${sel.quote}“` : t("commentOnNote")}</p>
    <textarea bind:value={draft} rows="3" maxlength="4000" placeholder={t("commentWrite")} aria-label={t("commentWrite")}></textarea>
    <button class="btn sm primary" type="submit" disabled={!draft.trim()}>{t("commentSend")}</button>
  </form>
  {#each threads as c (c.id)}
    <article class="thread" class:active={notes.activeThread === c.id} class:done={!!c.resolved_at}>
      {#if c.quote}<blockquote>{c.quote}</blockquote>{/if}
      <div class="cm"><b>{c.author ?? "?"}</b> <span class="muted">{when(c.created_at)}</span><p>{c.body}</p></div>
      {#each repliesOf(c.id) as r (r.id)}
        <div class="cm reply"><b>{r.author ?? "?"}</b> <span class="muted">{when(r.created_at)}</span><p>{r.body}</p>
          {#if mine(r.author_id) || owner}<button class="lnk" onclick={() => void change("DELETE", r.id)}>{t("commentDelete")}</button>{/if}</div>
      {/each}
      <form class="rep" onsubmit={(e) => { e.preventDefault(); void send(c.id, replies[c.id] ?? ""); }}>
        <input bind:value={replies[c.id]} placeholder={t("commentReply")} aria-label={t("commentReply")} maxlength="4000" />
      </form>
      <div class="acts">
        {#if mine(c.author_id) || mayEdit}<button class="lnk" onclick={() => void change("PATCH", c.id, { resolved: !c.resolved_at })}>{c.resolved_at ? t("commentReopen") : t("commentResolve")}</button>{/if}
        {#if mine(c.author_id) || owner}<button class="lnk" onclick={() => void change("DELETE", c.id)}>{t("commentDelete")}</button>{/if}
      </div>
    </article>
  {:else}<p class="muted">{t("commentNone")}</p>{/each}
  {#if doneCount}<label class="muted chk"><input type="checkbox" bind:checked={showDone} /> {t("commentShowDone")} ({doneCount})</label>{/if}
</aside>

<style>
  .detail{border-left:1px solid var(--line);background:var(--side);padding:1rem 1rem 1.75rem;display:flex;flex-direction:column;gap:0.75rem;overflow:auto;min-height:0}
  .detail > :global(*){flex:none}
  .top{display:flex;justify-content:space-between;align-items:center;gap:0.5rem;font-size:0.8125rem}
  .muted{color:var(--muted);font-size:0.8125rem}
  .compose{display:grid;gap:0.5rem;justify-items:start}
  .compose textarea{width:100%;resize:vertical}
  .on{margin:0;overflow-wrap:anywhere}
  .thread{background:var(--bg);border-radius:14px;padding:0.75rem 0.875rem;display:grid;gap:0.5rem;font-size:0.875rem}
  .thread.active{outline:2px solid var(--accent)}
  .thread.done{opacity:.7}
  blockquote{margin:0;padding-left:0.625rem;border-left:3px solid var(--orange);color:var(--muted);font-size:0.8125rem;overflow-wrap:anywhere}
  .cm p{margin:0.125rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
  .reply{padding-left:0.75rem;border-left:1px solid var(--line)}
  .rep input{width:100%;padding:0.375rem 0.625rem}
  .acts{display:flex;gap:0.875rem}
  .lnk{color:var(--muted);font-size:0.75rem}
  .lnk:hover{color:var(--accent)}
  .chk{display:flex;gap:0.5rem;align-items:center}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
</style>
