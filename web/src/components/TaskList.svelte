<script lang="ts">
  import { addDays, dateStr } from "../lib/dates";
  import { taskExample } from "../lib/examples";
  import { i18n, t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";
  import { COLORS, SMART_COLOR } from "../lib/model";
  import { parseSmart } from "../lib/smart";
  import Icon from "./Icon.svelte";
  import Search from "./Search.svelte";
  import TaskRow from "./TaskRow.svelte";

  let title = $state("");
  let target = $state("");
  const list = $derived(store.currentList);
  const smart = $derived(store.view.kind === "smart" ? store.view.smart : null);
  const tagKey = $derived(store.view.kind === "tag" ? store.view.key : null);
  const tagGroup = $derived(tagKey ? store.tagGroups.find((g) => g.key === tagKey) : undefined);
  const tag = $derived(tagKey !== null ? (tagGroup?.name ?? tagKey) : null);
  const heading = $derived(store.searching ? `${t("search")}: ${store.query.trim()}` : tag !== null ? `#${tag}` : smart ? t(`smart_${smart}` as never) : (list?.name ?? ""));
  const color = $derived(store.searching ? "var(--ink)" : smart ? SMART_COLOR[smart] : tag !== null ? (tagGroup?.color ?? "var(--accent)") : (list?.color ?? "var(--accent)"));
  const count = $derived(store.searching ? store.rows.length : smart ? store.counts[smart] : list ? (store.listCounts[list.id] ?? 0) : tagGroup?.count ?? 0);
  // quick entry from a smart list goes to the chosen list, by default the first one (open question in CLAUDE.md)
  const targetId = $derived(list?.id ?? store.lists.find((l) => l.id === target)?.id ?? store.lists[0]?.id);
  const canAdd = $derived(!store.searching && store.view.kind !== "tag" && smart !== "done" && (smart !== null || list !== null));
  // a new key remounts the header and rows, which plays the enter animation of .view
  const viewKey = $derived(store.view.kind === "smart" ? `s:${store.view.smart}` : store.view.kind === "list" ? `l:${store.view.id}` : store.view.kind === "tag" ? `t:${store.view.key}` : "x");
  // another example in every view and after every added task
  let added = $state(0);
  const example = $derived.by(() => { void viewKey; void added; return taskExample(i18n.lang); });
  const fmt = (o: Intl.DateTimeFormatOptions, d: Date) => new Intl.DateTimeFormat(i18n.lang, o).format(d);
  const sub = $derived.by(() => {
    if (store.searching) return "";
    if (smart === "today") {
      const n = store.tasks.filter((x) => x.completedAt && dateStr(new Date(x.completedAt)) === store.today).length;
      return `${t("doneCount", String(n))} · ${fmt({ weekday: "long", day: "numeric", month: "long" }, new Date(`${store.today}T12:00:00`))}`;
    }
    if (list && store.sharedLists.has(list.id)) {
      const others = store.membersOf(list.id).filter((m) => m.user_id !== store.me?.id).map((m) => m.display_name);
      return others.length ? t("sharedWithNames", others.join(", ")) : t("sharedWith");
    }
    return "";
  });
  // today: overdue first under its own heading, then today
  const rows = $derived(smart === "today" ? [...store.rows.filter((r) => isLate(r.task.remindDate)), ...store.rows.filter((r) => !isLate(r.task.remindDate))] : store.rows);
  function isLate(d: string | null) { return d != null && d < store.today; }

  function add(e: SubmitEvent) {
    e.preventDefault();
    const v = title.trim();
    if (!v || !targetId) return;
    const extra = smart === "today" ? { remind_date: store.today } : smart === "scheduled" ? { remind_date: addDays(store.today, 1) }
      : smart === "urgent" ? { urgent: true } : {};
    const r = parseSmart(v, store.today);
    store.addParsed(targetId, r.title, { ...extra, ...r.fields }, r.tags);
    title = "";
    added += 1;
  }
  const month = (iso: string | null) => (iso ? fmt({ month: "long", year: "numeric" }, new Date(iso)) : "");
  const del = () => { if (list) store.deleteList(list); };
</script>

<section class="main" aria-live="polite">
  <Search />
  {#key viewKey}
  <div class="view">
  <header>
    {#if list && !store.searching}
      <input class="h1" style:color value={list.name} aria-label={t("renameList")} maxlength="200"
        onblur={(e) => store.renameList(list, e.currentTarget.value.trim())}
        onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    {:else if store.view.kind === "tag" && !store.searching}
      <input class="h1" style:color value={tag ?? ""} aria-label={t("renameTag")} maxlength="100"
        onblur={(e) => store.renameTag((store.view as { key: string }).key, e.currentTarget.value)}
        onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    {:else}
      <h1 style:color>{heading}</h1>
    {/if}
    <span class="count" style:color>{count}</span>
  </header>
  {#if sub}<p class="sub">{sub}</p>{/if}

  {#if list && !store.searching}
    <div class="tools">
      <label><input type="checkbox" bind:checked={store.showDone} /> {t("showDone")}</label>
      <button class="btn sm" onclick={() => (store.styleListId = list.id)}>{t("look")}</button>
      <button class="btn sm" onclick={() => { store.selectedId = null; store.shareListId = store.shareListId === list.id ? null : list.id; }}>{store.sharedLists.has(list.id) ? t("sharedWith") : t("share")}</button>
      {#if store.isOwner(list.id)}<button class="btn sm danger" onclick={del}>{t("deleteList")}</button>{/if}
    </div>
  {:else if store.view.kind === "tag" && !store.searching}
    <div class="tools">
      <div class="sw" role="group" aria-label={t("color")}>
        {#each COLORS as c (c)}<button class="swatch" class:sel={tagGroup?.color === c} style:--c={c} aria-label={c} onclick={() => store.setTagColor((store.view as { key: string }).key, c)}></button>{/each}
      </div>
      <button class="btn sm danger" onclick={() => { if (confirm(t("confirmDeleteTag", tag ?? ""))) store.deleteTag((store.view as { key: string }).key); }}>{t("deleteTag")}</button>
    </div>
  {/if}

  {#if store.searching}
    <div class="seg" role="group" aria-label={t("search")}>
      {#each ["all", "open", "done"] as k (k)}
        <button class:on={store.searchScope === k} aria-pressed={store.searchScope === k} onclick={() => (store.searchScope = k as "all" | "open" | "done")}>{t(`scope_${k}` as never)}</button>
      {/each}
    </div>
  {/if}

  <div class="rows">
    {#each rows as r, i (r.task.id)}
      {#if smart === "done" && (i === 0 || month(r.task.completedAt) !== month(rows[i - 1]!.task.completedAt))}<h2 class="grp">{month(r.task.completedAt)}</h2>{/if}
      {#if smart === "today" && (i === 0 || isLate(r.task.remindDate) !== isLate(rows[i - 1]!.task.remindDate))}<h2 class="grp" class:late={isLate(r.task.remindDate)}>{isLate(r.task.remindDate) ? t("overdue") : t("today")}</h2>{/if}
      <TaskRow task={r.task} depth={r.depth} showList={store.flat} reorder={!store.flat} />
    {/each}
    {#if smart === "done"}
      {#each store.archive as x (x.id)}
        {#if month(x.completedAt) !== month((store.archive[store.archive.indexOf(x) - 1] ?? rows.at(-1)?.task)?.completedAt ?? null)}<h2 class="grp">{month(x.completedAt)}</h2>{/if}
        <div class="old"><span class="chk"><Icon name="check" size={14} /></span>
          <span class="otitle">{x.title}<span class="ometa">{store.lists.find((l) => l.id === x.listId)?.name ?? ""} · {t("doneOn", fmt({ day: "numeric", month: "numeric", year: "numeric" }, new Date(x.completedAt ?? 0)))}</span></span></div>
      {/each}
      {#if store.archiveMore}
        <button class="btn more" onclick={() => void store.loadArchive()}>{t("olderDone")}</button>
        <p class="hint">{t("olderHint")}</p>
      {/if}
    {/if}
    {#if rows.length === 0 && store.archive.length === 0 && store.lists.length > 0}<p class="hint">{store.searching ? t("noResults") : t("empty")}</p>{/if}
  </div>

  </div>
  {/key}

  {#if canAdd}
    {#if store.lists.length === 0}
      <p class="hint">{t("noLists")}</p>
    {:else}
      <form class="quick" onsubmit={add}>
        <Icon name="plus" />
        <input data-add bind:value={title} placeholder={t("addTaskHint", example)} aria-label={t("addTask")} maxlength="1000" />
        {#if smart}
          <span class="pick">
            <select value={targetId} onchange={(e) => (target = e.currentTarget.value)} aria-label={t("chooseList")}>
              {#each store.lists as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
            </select>
          </span>
        {/if}
        <kbd aria-hidden="true">N</kbd>
      </form>
      <p class="hint">{t("smartHint")}</p>
    {/if}
  {/if}
</section>

<style>
  .main{padding:1.625rem 2rem;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:0}
  .view{display:flex;flex-direction:column;transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out)}
  @starting-style{.view{opacity:0;transform:translateY(4px)}}
  @media (prefers-reduced-motion:reduce){@starting-style{.view{transform:none}}}
  header{display:flex;align-items:baseline;justify-content:space-between;gap:1rem;margin-top:0.5rem}
  h1,.h1,.count{transition:color 200ms var(--ease-out)}
  h1,.h1{font-size:2.125rem;font-weight:800;letter-spacing:-.03em;line-height:1.15;margin:0}
  .h1{border:1px solid transparent;background:none;padding:0 0.375rem;margin-left:-0.4375rem;min-width:0;flex:1;border-radius:9px}
  .h1:hover,.h1:focus{border-color:var(--line)}
  .count{font-size:2.125rem;font-weight:800;letter-spacing:-.03em;line-height:1.15;font-variant-numeric:tabular-nums}
  .sub{color:var(--muted);font-size:0.8125rem;margin:2px 0 1rem}
  .tools{display:flex;align-items:center;gap:0.5rem;color:var(--muted);font-size:0.8125rem;margin:0.5rem 0 0.375rem;flex-wrap:wrap}
  .tools label{display:flex;align-items:center;gap:0.375rem;margin-right:0.375rem}
  .tools input{padding:0}
  .rows{display:grid;margin-top:0.25rem}
  .hint{color:var(--muted);font-size:0.75rem;margin:0.5rem 0.25rem 0}
  .rows .hint{font-size:0.9375rem}
  .sw{display:flex;gap:0.375rem}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.sel{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--c)}
  .grp{font-size:0.8125rem;font-weight:700;color:var(--muted);margin:1.125rem 0 0.25rem;padding-bottom:0.375rem;border-bottom:1px solid var(--line)}
  .grp.late{color:var(--red)}
  .old{display:flex;gap:0.75rem;align-items:flex-start;padding:0.625rem 0.5rem;border-bottom:1px solid var(--line);color:var(--muted)}
  .old .chk{width:24px;height:24px;border-radius:50%;background:var(--muted);display:grid;place-items:center;color:#fff;flex:none;margin-top:1px;opacity:.6}
  .otitle{display:grid;gap:0.1875rem;font-size:1rem;text-decoration:line-through}
  .ometa{font-size:0.8125rem;text-decoration:none}
  .more{justify-self:start;margin-top:0.75rem}
  .seg{display:inline-flex;gap:2px;background:var(--fill);border-radius:10px;padding:2px;align-self:flex-start;margin:0.5rem 0}
  .seg button{padding:0.3125rem 0.75rem;border-radius:8px;font-weight:600;font-size:0.8125rem}
  .seg .on{background:var(--bg);box-shadow:0 0 0 1px var(--line)}
  .quick{margin-top:1.25rem;background:var(--fill);border-radius:12px;padding:0.1875rem 0.875rem;color:var(--muted);display:flex;align-items:center;gap:0.625rem}
  .quick input{flex:1;border:0;background:none;padding:0.5rem 0;outline:none;color:var(--ink)}
  .pick{position:relative;display:inline-flex;align-items:center;flex:none;color:var(--muted)}
  .pick select{border-radius:7px;font-size:0.8125rem;line-height:1.2;padding:0.25rem 0.5rem;max-width:10rem;text-overflow:ellipsis}
  .pick select:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
  .pick :global(.i){position:absolute;right:0.375rem;pointer-events:none}
  .quick kbd{font:inherit;font-size:0.6875rem;background:var(--bg);border-radius:5px;padding:1px 0.375rem;border:1px solid var(--line)}
  .quick input:focus ~ kbd{display:none}
  @media (max-width:760px){.quick kbd{display:none}}
</style>
