<script lang="ts">
  import { api } from "../lib/api";
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";
  import { store } from "../lib/store.svelte";

  type Version = { id: string; reason: "auto" | "manual" | "restore"; created_at: string; created_by: string | null };
  const noteId = $derived(notes.historyId);
  const mayEdit = $derived(notes.access.edit);
  let list = $state<Version[]>([]);
  let sel = $state<{ id: string; doc: object } | null>(null);
  const code = (e: unknown) => (e as { code?: string }).code;

  const label = (v: Version) => (v.reason === "manual" ? t("versionManual", v.created_by ?? "") : v.reason === "restore" ? t("versionBefore", v.created_by ?? "") : t("versionAuto"));
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  async function load() {
    const id = noteId;
    if (!id) return;
    try { const r = await api<Version[]>(`/notes/nodes/${id}/versions`); if (notes.historyId === id) list = r; } catch { notes.historyId = null; }
  }
  $effect(() => { sel = null; list = []; void load(); });

  async function pick(v: Version) {
    try { const r = await api<{ id: string; doc: object }>(`/notes/versions/${v.id}`); sel = { id: v.id, doc: r.doc }; } catch { store.flash(t("errGeneric")); }
  }
  async function save() {
    try { await api(`/notes/nodes/${noteId}/versions`, { method: "POST" }); store.flash(t("versionSaved")); } catch (e) { store.flash(code(e) === "limit" ? t("versionLimit") : t("errGeneric")); }
    await load();
  }
  async function restore() {
    if (!sel) return;
    try { await api(`/notes/versions/${sel.id}/restore`, { method: "POST" }); store.flash(t("versionRestored")); } catch { store.flash(t("errGeneric")); }
    sel = null;
    await load();
  }
</script>

<aside class="detail" aria-label={t("historyTitle")}>
  <div class="top"><span class="muted">{t("historyTitle")}</span><button class="btn sm" onclick={() => (notes.historyId = null)}>{t("close")}</button></div>
  <p class="desc">{t("historyDesc")}</p>
  {#if mayEdit}<button class="btn sm save" onclick={() => void save()}>{t("historySave")}</button>{/if}
  <ul class="vs">
    {#each list as v (v.id)}
      <li><button class:on={sel?.id === v.id} onclick={() => void pick(v)}><span>{when(v.created_at)}</span><span class="muted">{label(v)}</span></button></li>
    {:else}<li class="muted none">{t("historyNone")}</li>{/each}
  </ul>
  {#if sel}
    {#key sel.id}
      <div class="prev">
        {#await import("./notes/Editor.svelte") then { default: Editor }}<Editor doc={sel.doc} editable={false} />{/await}
      </div>
    {/key}
    {#if mayEdit}<button class="btn primary" onclick={() => void restore()}>{t("versionRestore")}</button>{/if}
  {:else if list.length}<p class="muted none">{t("versionPick")}</p>{/if}
</aside>

<style>
  .detail{border-left:1px solid var(--line);background:var(--side);padding:1rem 1rem 1.75rem;display:flex;flex-direction:column;gap:0.75rem;overflow:auto;min-height:0}
  .detail > :global(*){flex:none}
  .top{display:flex;justify-content:space-between;align-items:center;gap:0.5rem;font-size:0.8125rem}
  .muted{color:var(--muted)}
  .desc{font-size:0.8125rem;color:var(--muted);margin:0;line-height:1.4}
  .save{align-self:flex-start}
  .vs{list-style:none;margin:0;padding:0;background:var(--bg);border-radius:14px;overflow:hidden;max-height:14rem;overflow-y:auto}
  .vs li+li{border-top:1px solid var(--line)}
  .vs button{display:flex;flex-direction:column;gap:0.125rem;width:100%;padding:0.5rem 0.875rem;font-size:0.875rem}
  .vs button:hover,.vs button.on{background:var(--fill)}
  .vs .muted{font-size:0.75rem}
  .none{padding:0.5rem 0.875rem;font-size:0.8125rem}
  .prev{background:var(--bg);border-radius:14px;padding:0.5rem 1rem;font-size:0.875rem;overflow:auto;max-height:26rem}
  .prev :global(.ProseMirror.ProseMirror){min-height:0}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
</style>
