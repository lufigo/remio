<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";

  const note = $derived(notes.current);
  const coll = $derived(note ? notes.collectionOf(note) : null);
  const path = $derived.by(() => {
    const out: string[] = [];
    for (let n = note ? notes.node(note.parent_id) : null, guard = 0; n && guard < 50; n = notes.node(n.parent_id), guard++) out.unshift(n.title || t("untitled"));
    return out;
  });
  const focusEnd = () => document.querySelector<HTMLElement>(".ProseMirror")?.focus();
  // a note that was just created has no title yet: start there
  const focusIfEmpty = (el: HTMLInputElement) => { if (!el.value && !el.readOnly) el.focus(); };
</script>

<section class="main">
  {#if note && coll}
    <nav class="crumbs" aria-label={t("inCollection", coll.name)}>{[coll.name, ...path].join(" › ")}</nav>
    {#key note.id}
      <input class="title" value={note.title} placeholder={t("untitled")} aria-label={t("untitled")} maxlength="500" readonly={coll.role === "viewer"}
        {@attach focusIfEmpty}
        oninput={(e) => notes.setTitle(note.id, e.currentTarget.value)}
        onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusEnd(); } }} />
      {#await import("./notes/Editor.svelte") then { default: Editor }}
        <Editor name={note.id} user={store.me?.display_name ?? ""} editable={coll.role !== "viewer"} />
      {/await}
    {/key}
  {:else if notes.loaded}
    <p class="hint">{notes.collections.length ? t("notesPick") : t("notesNone")}</p>
  {/if}
</section>

<style>
  .main{padding:1.625rem 2rem;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:0.5rem;width:100%;max-width:50rem;margin:0 auto}
  .crumbs{font-size:0.8125rem;color:var(--muted)}
  .title{border:0;background:none;padding:0.25rem 0;font-size:2.125rem;font-weight:800;letter-spacing:-.03em;width:100%}
  .title::placeholder{color:var(--check)}
  .hint{color:var(--muted);margin-top:3rem;text-align:center}
</style>
