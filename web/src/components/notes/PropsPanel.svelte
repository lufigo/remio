<script lang="ts">
  import type { Doc } from "yjs";
  import { api } from "../../lib/api";
  import { t } from "../../lib/i18n.svelte";
  import { notes } from "../../lib/notes.svelte";
  import { inkOn, nextPosition, PROP_TYPES, resolveDefault, shape, shownDefs, TYPE_ICON, type NoteInfo, type PropDef, type PropType, type PropValue } from "../../lib/props";
  import { store } from "../../lib/store.svelte";
  import { uuid7 } from "../../lib/uuid";
  import Icon from "../Icon.svelte";

  // Header of a note (D-062): facts about it and its own properties. `canDefine`: may change the collection's set of properties.
  let { doc, noteId, editable, canDefine, collectionId }: { doc: Doc; noteId: string; editable: boolean; canDefine: boolean; collectionId: string | null } = $props();

  const OPEN_KEY = "remio.notes.props";
  let open = $state(localStorage.getItem(OPEN_KEY) !== "0");
  const toggle = () => { open = !open; localStorage.setItem(OPEN_KEY, open ? "1" : "0"); };
  let info = $state<NoteInfo | null>(null);
  let values = $state<Record<string, unknown>>({});
  let people = $state<{ user_id: string; display_name: string }[]>([]);
  let adding = $state<"" | "pick" | "new">("");
  let draft = $state({ name: "", type: "text" as PropType, options: "" });
  let renaming = $state<string | null>(null);

  const typeName = (x: PropType) => t(`prop${x[0]!.toUpperCase()}${x.slice(1)}` as "propText");
  const defs = $derived(info?.properties ?? []);
  const shown = $derived(shownDefs(defs, values));
  const addable = $derived(defs.filter((d) => !(d.id in values)));
  const noteChoices = $derived(notes.nodes.filter((n) => n.kind === "note" && n.collection_id === collectionId && n.id !== noteId));
  const code = (e: unknown) => (e as { code?: string }).code;
  const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  $effect(() => {
    const m = doc.getMap("props");
    const sync = () => { values = m.toJSON(); };
    sync();
    m.observe(sync);
    return () => m.unobserve(sync);
  });

  async function loadInfo() {
    try { info = await api<NoteInfo>(`/notes/nodes/${noteId}/info`); } catch { /* the panel keeps what it has */ }
  }
  $effect(() => { void notes.rev; void loadInfo(); });
  $effect(() => {
    if (!collectionId || people.length || !shown.some((d) => d.type === "user")) return;
    void api<typeof people>(`/notes/collections/${collectionId}/members`).then((r) => { people = r; }).catch(() => {});
  });

  // a note made in this session gets the defaults of its properties once the definitions are known
  $effect(() => {
    if (!info || !editable || !notes.fresh.has(noteId)) return;
    notes.fresh.delete(noteId);
    const m = doc.getMap("props");
    doc.transact(() => { for (const d of info!.properties) if (d.default_value !== null && d.default_value !== undefined && !m.has(d.id)) m.set(d.id, resolveDefault(d.default_value, store.me?.id ?? "") as never); });
  });

  const setVal = (id: string, v: PropValue) => doc.getMap("props").set(id, v === "" || (Array.isArray(v) && !v.length) ? null : v);
  const dropRow = (id: string) => doc.getMap("props").delete(id);

  async function createDef() {
    const name = draft.name.trim();
    if (!collectionId || !name) return;
    const choice = draft.type === "select" || draft.type === "multi";
    const seen = new Set<string>();
    const options = choice ? draft.options.split(",").map((s) => s.trim().slice(0, 100)).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase())).map((n) => ({ name: n, color: null })) : [];
    const id = uuid7();
    try { await api(`/notes/collections/${collectionId}/properties`, { method: "POST", body: { id, name, type: draft.type, options, position: nextPosition(defs) } }); }
    catch (e) { store.flash(code(e) === "conflict" ? t("propDup") : t("errGeneric")); return; }
    draft = { name: "", type: "text", options: "" };
    adding = "";
    await loadInfo();
    setVal(id, null);
  }
  async function renameDef(d: PropDef, raw: string) {
    renaming = null;
    const name = raw.trim();
    if (!name || name === d.name) return;
    try { await api(`/notes/properties/${d.id}`, { method: "PATCH", body: { name } }); } catch (e) { store.flash(code(e) === "conflict" ? t("propDup") : t("errGeneric")); }
    await loadInfo();
  }
  async function deleteDef(d: PropDef) {
    if (!collectionId) return;
    const used = (await api<PropDef[]>(`/notes/collections/${collectionId}/properties`).catch(() => [])).find((x) => x.id === d.id)?.used ?? 0;
    if (!confirm(t("propConfirmDelete", d.name, String(used)))) return;
    try { await api(`/notes/properties/${d.id}`, { method: "DELETE" }); } catch { store.flash(t("errGeneric")); }
    await loadInfo();
  }
  async function choose(d: PropDef, raw: string) {
    const v = raw.trim();
    if (!v) return;
    let opt = d.options.find((o) => o.name.toLowerCase() === v.toLowerCase())?.name;
    if (!opt) {
      if (!d.mine) return;
      if (d.options.length >= 50) { store.flash(t("propLimit")); return; }
      opt = v.slice(0, 100);
      try { await api(`/notes/properties/${d.id}`, { method: "PATCH", body: { options: [...d.options.map((o) => ({ name: o.name, color: o.color })), { name: opt, color: null }] } }); } catch { store.flash(t("errGeneric")); return; }
      await loadInfo();
    }
    if (d.type === "multi") { const cur = shape("multi", values[d.id]) as string[]; if (!cur.includes(opt)) setVal(d.id, [...cur, opt]); }
    else setVal(d.id, opt);
  }
  const colorOf = (d: PropDef, name: string) => (d.colored ? d.options.find((o) => o.name === name)?.color ?? null : null);
  const num = (d: PropDef, raw: string) => setVal(d.id, raw.trim() === "" || !Number.isFinite(Number(raw)) ? null : Number(raw));
  const safeUrl = (v: unknown) => (typeof v === "string" && /^https?:\/\//i.test(v) ? v : null);
</script>

<section class="props" aria-label={t("propsTitle")}>
  <button class="head" onclick={toggle} aria-expanded={open}>
    <span>{t("propsTitle")}</span><Icon name={open ? "chevdown" : "chev"} size={14} />
  </button>
  {#if open}
    <dl class="sys">
      {#if info}
        <dt>{t("propCreated")}</dt><dd>{fmt(info.created_at)}</dd>
        <dt>{t("propChanged")}</dt><dd>{fmt(info.updated_at)}</dd>
        <dt>{t("propBy")}</dt><dd>{info.created_by}</dd>
        {#if info.path}<dt>{t("propPath")}</dt><dd>{info.path.join(" › ")}</dd>{/if}
        <dt>{t("propWords")}</dt><dd>{info.words}</dd>
        {#if info.backlinks.length}
          <dt>{t("propBacklinks")}</dt>
          <dd class="chips">{#each info.backlinks as b (b.id)}<button class="chip" onclick={() => store.go({ kind: "notes", id: b.id })}>{b.title || t("untitled")}</button>{/each}</dd>
        {/if}
      {/if}
    </dl>
    {#each shown as d (d.id)}
      <div class="pr">
        <span class="name">
          <Icon name={TYPE_ICON[d.type]} size={14} />
          {#if renaming === d.id}
            <input class="rn" value={d.name} maxlength="100" aria-label={t("propRename")} onchange={(e) => void renameDef(d, e.currentTarget.value)} onblur={() => (renaming = null)}
              onkeydown={(e) => { if (e.key === "Escape") renaming = null; }} {@attach (el: HTMLInputElement) => el.focus()} />
          {:else if d.mine}
            <button class="nm" title={t("propRename")} onclick={() => (renaming = d.id)}>{d.name}</button>
          {:else}<span class="nm">{d.name}</span>{/if}
        </span>
        <span class="val">
          {#if d.type === "text"}
            <input value={shape("text", values[d.id]) ?? ""} maxlength="2000" disabled={!editable} aria-label={d.name} onchange={(e) => setVal(d.id, e.currentTarget.value)} />
          {:else if d.type === "number"}
            <input type="number" value={shape("number", values[d.id]) ?? ""} disabled={!editable} aria-label={d.name} onchange={(e) => num(d, e.currentTarget.value)} />
          {:else if d.type === "date"}
            <input type="date" value={shape("date", values[d.id]) ?? ""} disabled={!editable} aria-label={d.name} onchange={(e) => setVal(d.id, e.currentTarget.value)} />
          {:else if d.type === "checkbox"}
            <input type="checkbox" class="cb" checked={shape("checkbox", values[d.id]) === true} disabled={!editable} aria-label={d.name} onchange={(e) => setVal(d.id, e.currentTarget.checked)} />
          {:else if d.type === "url"}
            <input type="url" value={shape("url", values[d.id]) ?? ""} maxlength="2000" disabled={!editable} aria-label={d.name} onchange={(e) => setVal(d.id, e.currentTarget.value)} />
            {#if safeUrl(values[d.id])}<a class="go" href={safeUrl(values[d.id])} target="_blank" rel="noopener noreferrer" aria-label={t("propOpen")}><Icon name="link" size={14} /></a>{/if}
          {:else if d.type === "select" || d.type === "multi"}
            {#if d.type === "multi"}
              {#each shape("multi", values[d.id]) as string[] as o (o)}
                <span class="chip" style:background={colorOf(d, o)} style:color={colorOf(d, o) ? inkOn(colorOf(d, o)!) : null}>{o}{#if editable}<button class="x" aria-label={t("remove")} onclick={() => setVal(d.id, (shape("multi", values[d.id]) as string[]).filter((x) => x !== o))}><Icon name="close" size={12} /></button>{/if}</span>
              {/each}
            {/if}
            {#if editable}
              <input list="opt-{d.id}" value={d.type === "select" ? (shape("select", values[d.id]) ?? "") : ""} placeholder={t("propPickOrType")} maxlength="100" aria-label={d.name}
                onchange={(e) => { void choose(d, e.currentTarget.value); if (d.type === "multi") e.currentTarget.value = ""; }} />
              <datalist id="opt-{d.id}">{#each d.options as o (o.name)}<option value={o.name}></option>{/each}</datalist>
            {:else if d.type === "select"}<span>{shape("select", values[d.id]) ?? ""}</span>{/if}
            {#if d.type === "select" && colorOf(d, shape("select", values[d.id]) as string)}<span class="dot" style:background={colorOf(d, shape("select", values[d.id]) as string)}></span>{/if}
          {:else if d.type === "user"}
            <select value={shape("user", values[d.id]) ?? ""} disabled={!editable} aria-label={d.name} onchange={(e) => setVal(d.id, e.currentTarget.value)}>
              <option value="">{t("propPersonNone")}</option>
              {#each people as p (p.user_id)}<option value={p.user_id}>{p.display_name}</option>{/each}
            </select>
          {:else if d.type === "note"}
            <select value={shape("note", values[d.id]) ?? ""} disabled={!editable} aria-label={d.name} onchange={(e) => setVal(d.id, e.currentTarget.value)}>
              <option value="">{t("propNoteNone")}</option>
              {#each noteChoices as n (n.id)}<option value={n.id}>{n.title || t("untitled")}</option>{/each}
            </select>
            {#if typeof values[d.id] === "string" && notes.node(values[d.id] as string)}
              <button class="go" aria-label={t("propOpen")} onclick={() => store.go({ kind: "notes", id: values[d.id] as string })}><Icon name="link" size={14} /></button>
            {/if}
          {/if}
        </span>
        {#if editable}<button class="x" title={t("propRemoveRow")} aria-label={t("propRemoveRow")} onclick={() => dropRow(d.id)}><Icon name="close" size={14} /></button>{/if}
      </div>
    {/each}
    {#if editable}
      {#if adding === ""}
        <button class="btn sm add" onclick={() => (adding = "pick")}><Icon name="plus" size={14} /> {t("propAdd")}</button>
      {:else if adding === "pick"}
        <div class="pick">
          {#each addable as d (d.id)}
            <span class="opt">
              <button onclick={() => { setVal(d.id, null); adding = ""; }}><Icon name={TYPE_ICON[d.type]} size={14} /> {d.name}</button>
              {#if d.mine}<button class="x" title={t("propDelete")} aria-label="{t('propDelete')}: {d.name}" onclick={() => void deleteDef(d)}><Icon name="trash" size={14} /></button>{/if}
            </span>
          {:else}<span class="none">{t("propNoMore")}</span>{/each}
          <span class="acts">
            {#if canDefine}<button class="btn sm" onclick={() => (adding = "new")}><Icon name="plus" size={14} /> {t("propNew")}</button>{/if}
            <button class="btn sm" onclick={() => (adding = "")}>{t("cancel")}</button>
          </span>
        </div>
      {:else}
        <form class="new" onsubmit={(e) => { e.preventDefault(); void createDef(); }}>
          <input bind:value={draft.name} placeholder={t("propName")} aria-label={t("propName")} maxlength="100" required {@attach (el: HTMLInputElement) => el.focus()} />
          <select bind:value={draft.type} aria-label={t("propType")}>{#each PROP_TYPES as p (p)}<option value={p}>{typeName(p)}</option>{/each}</select>
          {#if draft.type === "select" || draft.type === "multi"}<input bind:value={draft.options} placeholder={t("propOptions")} aria-label={t("propOptions")} />{/if}
          <button class="btn sm primary" type="submit">{t("propCreate")}</button>
          <button class="btn sm" type="button" onclick={() => (adding = "")}>{t("cancel")}</button>
        </form>
      {/if}
    {/if}
  {/if}
</section>

<style>
  .props{border:1px solid var(--line);border-radius:0.75rem;padding:0.375rem 0.75rem 0.625rem;font-size:0.875rem;display:grid;gap:0.25rem;margin:0.25rem 0 0.5rem}
  .head{display:flex;align-items:center;justify-content:space-between;color:var(--muted);font-size:0.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;padding:0.25rem 0}
  .sys{display:grid;grid-template-columns:9rem 1fr;gap:0.125rem 0.75rem;margin:0;color:var(--muted);font-size:0.8125rem}
  .sys dt,.sys dd{margin:0}
  .pr{display:grid;grid-template-columns:9rem 1fr 1.5rem;gap:0.75rem;align-items:center;min-height:2rem}
  .name{display:flex;align-items:center;gap:0.375rem;color:var(--muted);min-width:0}
  .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:inherit}
  button.nm:hover{color:var(--text,inherit)}
  .rn{padding:0.125rem 0.375rem;width:100%}
  .val{display:flex;flex-wrap:wrap;gap:0.375rem;align-items:center;min-width:0}
  .val input:not(.cb),.val select{padding:0.25rem 0.5rem;border-color:transparent;background:transparent;flex:1;min-width:6rem}
  .val input:not(.cb):hover,.val select:hover,.val input:not(.cb):focus{border-color:var(--line);background:var(--bg)}
  .cb{width:1.0625rem;height:1.0625rem}
  .chips{display:flex;flex-wrap:wrap;gap:0.375rem}
  .chip{display:inline-flex;align-items:center;gap:0.25rem;background:var(--fill);border-radius:0.5rem;padding:0.0625rem 0.5rem;color:inherit}
  .x{color:var(--muted);display:inline-flex;align-items:center}
  .x:hover{color:var(--red)}
  .go{color:var(--accent);display:inline-flex}
  .dot{width:0.625rem;height:0.625rem;border-radius:50%;flex:none}
  .add{justify-self:start;display:inline-flex;align-items:center;gap:0.25rem;margin-top:0.25rem}
  .pick{display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-top:0.25rem}
  .opt{display:inline-flex;align-items:center;gap:0.25rem;background:var(--fill);border-radius:0.5rem;padding:0.125rem 0.5rem}
  .opt button{display:inline-flex;align-items:center;gap:0.25rem}
  .none{color:var(--muted)}
  .acts,.new{display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center}
  .new{margin-top:0.25rem}
</style>
