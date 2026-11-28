<script lang="ts">
  import { addDays } from "../lib/dates";
  import { i18n, t } from "../lib/i18n.svelte";
  import type { Task } from "../lib/model";
  import { store } from "../lib/store.svelte";

  let { task, depth = 0, showList = false, reorder = false }: { task: Task; depth?: number; showList?: boolean; reorder?: boolean } = $props();
  let over = $state<"top" | "bottom" | null>(null);
  const dragged = $derived(store.dragId ? store.tasks.find((q) => q.id === store.dragId) : undefined);
  const listName = $derived(store.lists.find((l) => l.id === task.listId)?.name ?? "");
  const tags = $derived(store.tagsOf.get(task.id) ?? []);
  const who = $derived(store.sharedLists.has(task.listId) && task.assigneeId ? store.nameOf(task.listId, task.assigneeId) : "");
  const kids = $derived(store.kidCounts.get(task.id));
  const doneOn = $derived(task.completedAt && showList ? new Intl.DateTimeFormat(i18n.lang, { day: "numeric", month: "numeric" }).format(new Date(task.completedAt)) : "");
  const late = $derived(!task.completedAt && task.remindDate != null && task.remindDate < store.today);
  const when = $derived.by(() => {
    const d = task.remindDate;
    if (!d) return "";
    const base = d === store.today ? t("today") : d === addDays(store.today, 1) ? t("tomorrow")
      : new Intl.DateTimeFormat(i18n.lang, { day: "numeric", month: "short" }).format(new Date(`${d}T12:00:00`));
    return task.remindTime ? `${base} ${task.remindTime}` : base;
  });
</script>

<div class="row" draggable={reorder} class:over-top={over === "top"} class:over-bottom={over === "bottom"} class:dragging={store.dragId === task.id}
  ondragstart={(e) => { store.dragId = task.id; e.dataTransfer?.setData("text/plain", task.id); }}
  ondragend={() => { store.dragId = null; over = null; }}
  ondragover={(e) => { const d = dragged; if (!reorder || !d || d.id === task.id || d.listId !== task.listId || d.parentId !== task.parentId) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); over = e.clientY < r.top + r.height / 2 ? "top" : "bottom"; }}
  ondragleave={() => (over = null)}
  ondrop={(e) => { e.preventDefault(); const d = dragged; if (d && over) store.move(d, task, over === "top" ? "before" : "after"); over = null; store.dragId = null; }}
  role="presentation" class:sel={store.selectedId === task.id} class:done={!!task.completedAt} class:sub={depth > 0}>
  <button class="check" role="checkbox" aria-checked={!!task.completedAt} aria-label={t("completed")} onclick={() => store.toggleDone(task)}>
    {#if task.completedAt}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>{/if}
  </button>
  <button class="body" title={reorder ? t("moveHint") : undefined} onclick={() => (store.selectedId = task.id)}
    onkeydown={(e) => { if (reorder && e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); store.nudge(task, e.key === "ArrowUp" ? -1 : 1); } }}>
    <span class="title">{#if task.recurring}<span class="rep" role="img" aria-label={t("repeat")}>↻</span>{/if}{#if task.priority}<b class="prio" aria-label={`${t("priority")}: ${t(`prio_${task.priority}` as never)}`}>{"!".repeat(task.priority)}</b>{/if}{#if task.urgent}<b class="urg" role="img" aria-label={t("urgent")}>⏰</b>{/if}{task.title}</span>
    {#if showList || when || task.flagged || tags.length || who || kids || doneOn}
      <span class="meta">
        {#if showList}<span>{listName}</span>{/if}
        {#if doneOn}<span>{t("doneOn", doneOn)}</span>{/if}
        {#if when}<span class:late>{when}</span>{/if}
        {#if kids}<span>{kids.done}/{kids.total}</span>{/if}
        {#each tags as g (g.id)}<span class="tag" style:color={g.color ?? undefined}>#{g.name}</span>{/each}
        {#if who}<span>→ {who}</span>{/if}
        {#if task.flagged}<span class="flag" aria-label={t("flagged")}>⚑</span>{/if}
      </span>
    {/if}
  </button>
</div>

<style>
  .row{display:flex;gap:12px;align-items:flex-start;padding:8px 10px;border-radius:10px}
  .row.dragging{opacity:.5}
  .row.over-top{box-shadow:0 -2px 0 var(--accent)}
  .row.over-bottom{box-shadow:0 2px 0 var(--accent)}
  .row.sub{margin-left:30px}
  .row.sel{background:var(--fill)}
  .check{width:22px;height:22px;border-radius:50%;border:1.5px solid var(--check);flex:none;margin-top:1px;display:grid;place-items:center;transition:background-color 140ms ease,border-color 140ms ease,transform 120ms var(--ease-out)}
  .done .check{background:var(--accent);border-color:var(--accent)}
  .check svg{width:14px;height:14px;fill:none;stroke:#fff;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
  .body{flex:1;min-width:0;display:grid;gap:1px}
  .title{overflow-wrap:anywhere;transition:color 160ms ease}
  .done .title{color:var(--muted);text-decoration:line-through}
  .rep{color:var(--muted);margin-right:6px}
  .prio{color:var(--orange);margin-right:6px}
  .urg{color:var(--orange);margin-right:6px}
  .meta{display:flex;gap:10px;font-size:13px;color:var(--muted)}
  .late{color:var(--red)}
  .tag{color:var(--accent)}
  .flag{color:var(--orange)}
</style>
