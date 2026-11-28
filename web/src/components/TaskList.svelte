<script lang="ts">
  import { addDays } from "../lib/dates";
  import { i18n, t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";
  import { COLORS } from "../lib/model";
  import TaskRow from "./TaskRow.svelte";

  let title = $state("");
  let target = $state("");
  const list = $derived(store.currentList);
  const smart = $derived(store.view.kind === "smart" ? store.view.smart : null);
  const tag = $derived(store.view.kind === "tag" ? store.tagGroups.find((g) => g.key === (store.view as { key: string }).key)?.name ?? (store.view as { key: string }).key : null);
  const heading = $derived(store.searching ? `${t("search")}: ${store.query.trim()}` : tag !== null ? `#${tag}` : smart ? t(`smart_${smart}` as never) : (list?.name ?? ""));
  // quick entry from a smart list goes to the chosen list, by default the first one (open question in CLAUDE.md)
  const targetId = $derived(list?.id ?? store.lists.find((l) => l.id === target)?.id ?? store.lists[0]?.id);
  const canAdd = $derived(!store.searching && store.view.kind !== "tag" && smart !== "done" && (smart !== null || list !== null));

  function add(e: SubmitEvent) {
    e.preventDefault();
    const v = title.trim();
    if (!v || !targetId) return;
    const extra = smart === "today" ? { remind_date: store.today } : smart === "scheduled" ? { remind_date: addDays(store.today, 1) }
      : smart === "urgent" ? { urgent: true } : {};
    store.addTask(targetId, v, extra);
    title = "";
  }
  const month = (iso: string | null) => (iso ? new Intl.DateTimeFormat(i18n.lang, { month: "long", year: "numeric" }).format(new Date(iso)) : "");
  function del() {
    if (list && confirm(t("confirmDeleteList", list.name))) store.deleteList(list);
  }
</script>

<section class="main" aria-live="polite">
  <header>
    {#if list && !store.searching}
      <input class="h1" value={list.name} aria-label={t("renameList")} maxlength="200"
        onblur={(e) => store.renameList(list, e.currentTarget.value.trim())}
        onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <div class="tools">
        <label><input type="checkbox" bind:checked={store.showDone} /> {t("showDone")}</label>
        <button class="btn" onclick={() => (store.styleListId = list.id)}>{t("look")}</button>
        <button class="btn" onclick={() => (store.shareListId = list.id)}>{store.sharedLists.has(list.id) ? t("sharedWith") : t("share")}</button>
        {#if store.isOwner(list.id)}<button class="btn danger" onclick={del}>{t("deleteList")}</button>{/if}
      </div>
    {:else if store.view.kind === "tag" && !store.searching}
      <input class="h1" value={tag ?? ""} aria-label={t("renameTag")} maxlength="100"
        onblur={(e) => store.renameTag((store.view as { key: string }).key, e.currentTarget.value)}
        onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <div class="tools">
        <div class="sw" role="group" aria-label={t("color")}>
          {#each COLORS as c (c)}<button class="swatch" class:sel={store.tagGroups.find((g) => g.key === (store.view as { key: string }).key)?.color === c} style:--c={c} aria-label={c} onclick={() => store.setTagColor((store.view as { key: string }).key, c)}></button>{/each}
        </div>
        <button class="btn danger" onclick={() => { if (confirm(t("confirmDeleteTag", tag ?? ""))) store.deleteTag((store.view as { key: string }).key); }}>{t("deleteTag")}</button></div>
    {:else}
      <h1>{heading}</h1>
    {/if}
  </header>

  {#if canAdd}
    {#if store.lists.length === 0}
      <p class="hint">{t("noLists")}</p>
    {:else}
      <form onsubmit={add}>
        <input bind:value={title} placeholder={t("addTask")} aria-label={t("addTask")} maxlength="1000" />
        {#if smart}
          <select value={targetId} onchange={(e) => (target = e.currentTarget.value)} aria-label={t("chooseList")}>
            {#each store.lists as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
          </select>
        {/if}
      </form>
    {/if}
  {/if}

  {#if store.searching}
    <div class="seg" role="group" aria-label={t("search")}>
      {#each ["all", "open", "done"] as k (k)}
        <button class:on={store.searchScope === k} aria-pressed={store.searchScope === k} onclick={() => (store.searchScope = k as "all" | "open" | "done")}>{t(`scope_${k}` as never)}</button>
      {/each}
    </div>
  {/if}

  <div class="rows">
    {#each store.rows as r, i (r.task.id)}
      {#if smart === "done" && (i === 0 || month(r.task.completedAt) !== month(store.rows[i - 1]!.task.completedAt))}<h2 class="grp">{month(r.task.completedAt)}</h2>{/if}
      <TaskRow task={r.task} depth={r.depth} showList={store.flat} reorder={!store.flat} />
    {/each}
    {#if store.rows.length === 0 && store.lists.length > 0}<p class="hint">{store.searching ? t("noResults") : t("empty")}</p>{/if}
  </div>
</section>

<style>
  .main{padding:24px 28px;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:14px}
  header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
  h1,.h1{font-size:28px;font-weight:700;letter-spacing:-.02em;margin:0}
  .h1{border:1px solid transparent;background:none;padding:2px 6px;margin-left:-6px;min-width:0;flex:1}
  .h1:hover,.h1:focus{border-color:var(--line)}
  .tools{display:flex;align-items:center;gap:14px;color:var(--muted);font-size:14px}
  .tools label{display:flex;align-items:center;gap:6px}
  .tools input{padding:0}
  form{display:flex;gap:8px}
  form input{flex:1}
  .rows{display:grid;gap:2px}
  .hint{color:var(--muted)}
  .sw{display:flex;gap:6px}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.sel{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--c)}
  .grp{font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin:12px 10px 4px}
  .seg{display:inline-flex;gap:2px;background:var(--fill);border-radius:10px;padding:2px;align-self:flex-start}
  .seg button{padding:5px 12px;border-radius:8px;font-weight:600;font-size:13px}
  .seg .on{background:var(--bg);box-shadow:0 0 0 1px var(--line)}
</style>
