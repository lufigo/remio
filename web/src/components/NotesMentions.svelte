<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";

  $effect(() => { notes.ensure(); void notes.loadMentions(); });
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
</script>

<section class="main">
  <h1>{t("mentions")}</h1>
  <p class="hint">{t("mentionsHint")}</p>
  <ul>
    {#each notes.mentions as m (m.id)}
      <li><button class="what" onclick={() => store.go({ kind: "notes", id: m.id })}><span class="title">{m.title || t("untitled")}</span><span class="meta">{when(m.updated_at)}</span></button></li>
    {:else}<li class="hint">{t("mentionsNone")}</li>{/each}
  </ul>
</section>

<style>
  .main{padding:1.625rem 2rem;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:0.75rem}
  h1{font-size:2.125rem;font-weight:800;letter-spacing:-.03em;margin-top:0.5rem}
  .hint{color:var(--muted)}
  ul{list-style:none;margin:0;padding:0;display:grid}
  li{padding:0.625rem 0.25rem;border-bottom:1px solid var(--line)}
  .what{display:grid;gap:2px;min-width:0;width:100%}
  .title{overflow-wrap:anywhere}
  .meta{color:var(--muted);font-size:0.8125rem}
</style>
