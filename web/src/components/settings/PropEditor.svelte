<script lang="ts">
  import { t } from "../../lib/i18n.svelte";
  import { PROP_TYPES, TYPE_ICON, inkOn, type PropDef, type PropOption, type PropType } from "../../lib/props";
  import Icon from "../Icon.svelte";
  import ColorMixer from "./ColorMixer.svelte";

  // Editor of one property definition (D-063): a draft that is saved as a whole, so a type change is never half applied.
  type Coll = { id: string; name: string };
  let { def, collections, onsave, oncancel, ondelete }: {
    def: PropDef | null; collections: Coll[];
    onsave: (d: Draft) => void; oncancel: () => void; ondelete?: () => void;
  } = $props();
  export type Draft = { name: string; type: PropType; options: PropOption[]; colored: boolean; is_global: boolean; collections: string[]; default_value: unknown };

  // svelte-ignore state_referenced_locally
  let d = $state<Draft>({
    name: def?.name ?? "", type: def?.type ?? "text", options: (def?.options ?? []).map((o) => ({ ...o, was: o.name })),
    colored: def?.colored ?? false, is_global: def?.is_global ?? false, collections: [...(def?.collections ?? [])], default_value: def?.default_value ?? null,
  });
  let colorFor = $state<number | null>(null);
  let fresh = $state("");

  const choice = $derived(d.type === "select" || d.type === "multi");
  // only convertible types when the property already exists (the server refuses others)
  const CONVERT = ["text>url", "url>text", "text>number", "number>text", "text>select", "select>text", "text>multi", "multi>text", "select>multi", "multi>select"];
  const types = $derived(def ? PROP_TYPES.filter((x) => x === def.type || CONVERT.includes(`${def.type}>${x}`)) : PROP_TYPES);
  const typeName = (x: PropType) => t(`prop${x[0]!.toUpperCase()}${x.slice(1)}` as "propText");
  const names = $derived(new Set(d.options.map((o) => o.name)));

  function setType(x: PropType) {
    d.type = x;
    d.default_value = null;
    if (!(x === "select" || x === "multi")) d.colored = false;
  }
  function addOption() {
    const n = fresh.trim().slice(0, 100);
    if (!n || d.options.length >= 50 || d.options.some((o) => o.name.toLowerCase() === n.toLowerCase())) return;
    d.options.push({ name: n, color: null });
    fresh = "";
  }
  function rename(i: number, v: string) {
    const o = d.options[i]!;
    const n = v.trim().slice(0, 100);
    if (!n || d.options.some((x, j) => j !== i && x.name.toLowerCase() === n.toLowerCase())) return;
    if (d.default_value === o.name) d.default_value = n;
    if (Array.isArray(d.default_value)) d.default_value = d.default_value.map((x) => (x === o.name ? n : x));
    o.name = n;
  }
  function drop(i: number) {
    const n = d.options[i]!.name;
    d.options.splice(i, 1);
    if (d.default_value === n) d.default_value = null;
    if (Array.isArray(d.default_value)) d.default_value = d.default_value.filter((x) => x !== n);
  }
  const toggleColl = (id: string) => { d.collections = d.collections.includes(id) ? d.collections.filter((x) => x !== id) : [...d.collections, id]; };
  const toggleMulti = (n: string) => { const cur = (Array.isArray(d.default_value) ? d.default_value : []) as string[]; const next = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]; d.default_value = next.length ? next : null; };
  const ok = $derived(d.name.trim().length > 0);
</script>

<form class="ed" onsubmit={(e) => { e.preventDefault(); if (ok) onsave($state.snapshot(d) as Draft); }}>
  <div class="grid">
    <label>{t("spName")}<input bind:value={d.name} maxlength="100" required /></label>
    <label>{t("propType")}
      <select value={d.type} onchange={(e) => setType(e.currentTarget.value as PropType)}>{#each types as x (x)}<option value={x}>{typeName(x)}</option>{/each}</select>
    </label>
  </div>
  {#if def}<small>{t("spTypeHint")}</small>{/if}

  <fieldset>
    <legend>{t("spScope")}</legend>
    <label class="radio"><input type="radio" name="scope" checked={d.is_global} onchange={() => (d.is_global = true)} /> {t("spAll")}</label>
    <label class="radio"><input type="radio" name="scope" checked={!d.is_global} onchange={() => (d.is_global = false)} /> {t("spChosen")}</label>
    {#if !d.is_global}
      <div class="colls">
        {#each collections as c (c.id)}
          <label class="check"><input type="checkbox" checked={d.collections.includes(c.id)} onchange={() => toggleColl(c.id)} /> {c.name || t("untitled")}</label>
        {:else}<span class="muted">{t("spNoCollections")}</span>{/each}
      </div>
    {/if}
  </fieldset>

  {#if choice}
    <fieldset>
      <legend>{t("spOptions")}</legend>
      <label class="check"><input type="checkbox" bind:checked={d.colored} /> {t("spColored")}</label>
      {#if def}<small>{t("spRenameHint")}</small>{/if}
      <ul class="opts">
        {#each d.options as o, i (i)}
          <li>
            {#if d.colored}
              <button type="button" class="sw" style:background={o.color ?? "transparent"} aria-label="{t('spColor')}: {o.name}" aria-expanded={colorFor === i} onclick={() => (colorFor = colorFor === i ? null : i)}></button>
            {/if}
            <input value={o.name} maxlength="100" aria-label={t("spValueName")} onchange={(e) => { rename(i, e.currentTarget.value); e.currentTarget.value = o.name; }} />
            {#if d.colored && o.color}<span class="lab" style:background={o.color} style:color={inkOn(o.color)}>{o.name}</span>{/if}
            <button type="button" class="x" aria-label="{t('spRemove')}: {o.name}" onclick={() => drop(i)}><Icon name="close" size={14} /></button>
            {#if colorFor === i}<div class="pop"><ColorMixer value={o.color} onchange={(c) => (o.color = c)} /></div>{/if}
          </li>
        {/each}
      </ul>
      <div class="add">
        <input bind:value={fresh} maxlength="100" placeholder={t("spAddOption")} aria-label={t("spAddOption")} onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); addOption(); } }} />
        <button type="button" class="btn sm" onclick={addOption}><Icon name="plus" size={14} /> {t("spAddOption")}</button>
      </div>
    </fieldset>
  {/if}

  {#if d.type !== "note"}
    <fieldset>
      <legend>{t("spDefault")}</legend>
      <small>{t("spDefaultHint")}</small>
      {#if d.type === "text" || d.type === "url"}
        <input value={typeof d.default_value === "string" ? d.default_value : ""} maxlength="2000" aria-label={t("spDefault")} oninput={(e) => (d.default_value = e.currentTarget.value || null)} />
      {:else if d.type === "number"}
        <input type="number" value={typeof d.default_value === "number" ? d.default_value : ""} aria-label={t("spDefault")} oninput={(e) => (d.default_value = e.currentTarget.value === "" ? null : Number(e.currentTarget.value))} />
      {:else if d.type === "date"}
        <label class="check"><input type="checkbox" checked={d.default_value === "@today"} onchange={(e) => (d.default_value = e.currentTarget.checked ? "@today" : null)} /> {t("spToday")}</label>
        {#if d.default_value !== "@today"}<input type="date" value={typeof d.default_value === "string" ? d.default_value : ""} aria-label={t("spDefault")} oninput={(e) => (d.default_value = e.currentTarget.value || null)} />{/if}
      {:else if d.type === "checkbox"}
        <select value={d.default_value === true ? "1" : d.default_value === false ? "0" : ""} aria-label={t("spDefault")} onchange={(e) => (d.default_value = e.currentTarget.value === "" ? null : e.currentTarget.value === "1")}>
          <option value="">{t("spNoDefault")}</option><option value="1">{t("spYes")}</option><option value="0">{t("spNo")}</option>
        </select>
      {:else if d.type === "select"}
        <select value={typeof d.default_value === "string" ? d.default_value : ""} aria-label={t("spDefault")} onchange={(e) => (d.default_value = e.currentTarget.value || null)}>
          <option value="">{t("spNoDefault")}</option>{#each d.options as o (o.name)}<option value={o.name}>{o.name}</option>{/each}
        </select>
      {:else if d.type === "multi"}
        <div class="colls">{#each d.options as o (o.name)}<label class="check"><input type="checkbox" checked={Array.isArray(d.default_value) && d.default_value.includes(o.name)} onchange={() => toggleMulti(o.name)} /> {o.name}</label>{/each}</div>
      {:else if d.type === "user"}
        <label class="check"><input type="checkbox" checked={d.default_value === "@author"} onchange={(e) => (d.default_value = e.currentTarget.checked ? "@author" : null)} /> {t("spAuthor")}</label>
      {/if}
    </fieldset>
  {/if}

  <div class="acts">
    <button class="btn primary" type="submit" disabled={!ok}>{t("spSave")}</button>
    <button class="btn" type="button" onclick={oncancel}>{t("cancel")}</button>
    {#if ondelete}<button class="btn danger" type="button" onclick={ondelete}><Icon name="trash" size={14} /> {t("propDelete")}</button>{/if}
  </div>
</form>

<style>
  .ed{display:grid;gap:0.75rem;padding:0.875rem;border:1px solid var(--line);border-radius:0.75rem;background:var(--fill)}
  .grid{display:grid;grid-template-columns:1fr 12rem;gap:0.75rem}
  label{display:grid;gap:0.25rem;font-size:0.8125rem;color:var(--muted);font-weight:600}
  label input,label select,.add input,.opts input:not([type]),input:not([type]),input[type=number],input[type=date],select{font-weight:400;color:var(--ink);font-size:0.9375rem}
  small,.muted{color:var(--muted);font-size:0.75rem;font-weight:400}
  fieldset{border:0;padding:0;margin:0;display:grid;gap:0.375rem}
  legend{font-size:0.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);padding:0 0 0.25rem}
  .radio,.check{display:flex;align-items:center;gap:0.5rem;font-weight:400;color:var(--ink)}
  .radio input,.check input{padding:0}
  .colls{display:flex;flex-wrap:wrap;gap:0.25rem 1rem;padding-left:1.5rem}
  .opts{list-style:none;margin:0;padding:0;display:grid;gap:0.375rem}
  .opts li{display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;position:relative}
  .opts li input{flex:1;min-width:8rem}
  .sw{width:1.5rem;height:1.5rem;border-radius:50%;border:1px solid var(--line);flex:none}
  .lab{border-radius:0.5rem;padding:0.0625rem 0.5rem;font-size:0.8125rem}
  .x{color:var(--muted);display:inline-flex}
  .x:hover{color:var(--red)}
  .pop{flex-basis:100%}
  .add{display:flex;gap:0.5rem;align-items:center}
  .add input{flex:1}
  .acts{display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center}
  .danger{margin-left:auto;color:var(--red);display:inline-flex;align-items:center;gap:0.25rem}
</style>
