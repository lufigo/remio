<script lang="ts">
  import { api } from "../../lib/api";
  import { t } from "../../lib/i18n.svelte";
  import { notes } from "../../lib/notes.svelte";
  import { nextPosition, TYPE_ICON, type PropDef } from "../../lib/props";
  import { store } from "../../lib/store.svelte";
  import { uuid7 } from "../../lib/uuid";
  import Icon from "../Icon.svelte";
  import PropEditor, { type Draft } from "./PropEditor.svelte";

  // Management of the property definitions of the signed-in owner (D-063): fields, their values, scope and defaults.
  type Coll = { id: string; name: string };
  let props = $state<PropDef[]>([]);
  let collections = $state<Coll[]>([]);
  let loaded = $state(false);
  let editing = $state<string | "new" | null>(null);

  const code = (e: unknown) => (e as { code?: string }).code;
  const typeName = (x: string) => t(`prop${x[0]!.toUpperCase()}${x.slice(1)}` as "propText");
  async function load() {
    try {
      const r = await api<{ collections: Coll[]; properties: PropDef[] }>("/notes/properties");
      props = r.properties; collections = r.collections;
    } catch { store.flash(t("errGeneric")); }
    loaded = true;
  }
  void load();

  const scope = (d: PropDef) => (d.is_global ? t("spAll") : d.collections?.length ? d.collections.map((id) => collections.find((c) => c.id === id)?.name || t("untitled")).join(", ") : t("spNone"));
  const fail = (e: unknown) => store.flash(code(e) === "conflict" ? t("propDup") : code(e) === "limit" ? t("propLimit") : t("errGeneric"));

  async function save(d: Draft) {
    const cur = editing === "new" ? null : props.find((p) => p.id === editing) ?? null;
    const choice = d.type === "select" || d.type === "multi";
    const common = { name: d.name.trim(), colored: choice && d.colored, is_global: d.is_global, collections: d.is_global ? [] : d.collections, default_value: d.default_value };
    try {
      if (!cur) await api("/notes/properties", { method: "POST", body: { id: uuid7(), type: d.type, ...(choice ? { options: d.options.map((o) => ({ name: o.name, color: o.color })) } : {}), position: nextPosition(props), ...common } });
      else {
        const typeChanged = d.type !== cur.type;
        const opts = choice && (!typeChanged || d.options.length || (cur.type === "select" || cur.type === "multi")) ? { options: d.options.map((o) => ({ name: o.name, color: o.color, ...(o.was && o.was !== o.name ? { was: o.was } : {}) })) } : {};
        await api(`/notes/properties/${cur.id}`, { method: "PATCH", body: { ...(typeChanged ? { type: d.type } : {}), ...opts, ...common } });
      }
    } catch (e) { fail(e); return; }
    editing = null;
    await load();
    notes.rev++; // the open note re-reads its definitions
  }
  async function remove(p: PropDef) {
    if (!confirm(t("propConfirmDelete", p.name, String(p.used ?? 0)))) return;
    try { await api(`/notes/properties/${p.id}`, { method: "DELETE" }); } catch { store.flash(t("errGeneric")); return; }
    editing = null;
    await load();
    notes.rev++;
  }
</script>

<h3>{t("spTitle")}</h3>
<p class="hint">{t("spHint")}</p>
{#if !loaded}<p class="hint">…</p>{/if}
<ul class="list">
  {#each props as p (p.id)}
    <li>
      {#if editing === p.id}
        <PropEditor def={p} {collections} onsave={(d) => void save(d)} oncancel={() => (editing = null)} ondelete={() => void remove(p)} />
      {:else}
        <button class="row" onclick={() => (editing = p.id)} aria-label={p.name}>
          <Icon name={TYPE_ICON[p.type]} size={16} />
          <span class="nm">{p.name}<small>{typeName(p.type)} · {scope(p)}</small></span>
          <small class="used">{t("spUsed", String(p.used ?? 0))}</small>
          <Icon name="chev" size={14} />
        </button>
      {/if}
    </li>
  {:else}{#if loaded}<li class="hint">{t("spEmpty")}</li>{/if}{/each}
</ul>
{#if editing === "new"}
  <PropEditor def={null} {collections} onsave={(d) => void save(d)} oncancel={() => (editing = null)} />
{:else}
  <button class="btn" onclick={() => (editing = "new")}><Icon name="plus" size={14} /> {t("spNew")}</button>
{/if}

<style>
  h3{font-size:1.0625rem;margin:0}
  .hint{color:var(--muted);font-size:0.8125rem;margin:0}
  .list{list-style:none;margin:0.25rem 0 0.5rem;padding:0;display:grid;gap:0.375rem}
  .row{display:flex;align-items:center;gap:0.625rem;width:100%;text-align:left;padding:0.5rem 0.75rem;border:1px solid var(--line);border-radius:0.625rem;color:var(--ink)}
  .row:hover{background:var(--fill)}
  .nm{display:grid;flex:1;min-width:0}
  .nm small,.used{color:var(--muted);font-size:0.75rem}
  .btn{justify-self:start;display:inline-flex;align-items:center;gap:0.25rem}
</style>
