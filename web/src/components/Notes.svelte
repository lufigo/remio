<script lang="ts">
  import { onMount } from "svelte";
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";
  import NotesSidebar from "./NotesSidebar.svelte";
  import NotesTrash from "./NotesTrash.svelte";

  const cur = $derived(notes.current);
  const trash = $derived(store.view.kind === "notes" && store.view.page === "trash");

  onMount(() => {
    void notes.load();
    const refresh = () => void notes.load(); // the server's hint: another tab or device changed the tree
    window.addEventListener("remio:hint", refresh);
    return () => window.removeEventListener("remio:hint", refresh);
  });
</script>

<button class="menu" aria-label={t("menu")} aria-expanded={store.navOpen} onclick={() => (store.navOpen = !store.navOpen)}><Icon name="menu" /></button>
{#if store.navOpen}<div class="navback" role="presentation" onclick={() => (store.navOpen = false)}></div>{/if}
<div class="app" class:navopen={store.navOpen}>
  <NotesSidebar onsearch={() => (store.globalSearch = true)} />
  {#if trash}
    <NotesTrash />
  {:else if cur}
    {#key cur.id}{#await import("./NoteEditor.svelte") then m}<m.default node={cur} />{/await}{/key} <!-- the editor and Yjs load on first use, tasks stay light -->
  {:else}
    <main class="main soon">
      <Icon name="file" size={40} />
      <h1>{t("n_pick")}</h1>
      <p>{t("n_pickHint")}</p>
      {#if notes.loaded && notes.collections.length}
        <button class="btn primary" onclick={() => void notes.createNode(notes.collections[0]!.id, null, "note")}>{t("n_newNote")}</button>
      {/if}
    </main>
  {/if}
</div>

<style>
  .soon{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0.5rem;text-align:center;color:var(--muted)}
  .soon h1{font-size:1.25rem;color:var(--ink);margin:0}
  .soon p{margin:0 0 0.5rem;max-width:26rem}
</style>
