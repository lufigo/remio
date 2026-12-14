<script lang="ts">
  import { addDays } from "../lib/dates";
  import { i18n, t } from "../lib/i18n.svelte";
  import type { Task } from "../lib/model";
  import { onDestroy } from "svelte";
  import { collapse, pop } from "../lib/motion";
  import { taskMenu } from "../lib/menus";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  let { task, depth = 0, showList = false, reorder = false }: { task: Task; depth?: number; showList?: boolean; reorder?: boolean } = $props();
  let over = $state<"top" | "bottom" | null>(null);
  // A click that completes confirms itself (the circle fills, the check pops, a ring pulses), and the task is completed
  // only after it, about 0.7 s: otherwise it would leave Today before the confirmation could be seen. Reopening, the
  // keyboard and the menus act at once, and so does reduced motion.
  let completing = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const shown = $derived(!!task.completedAt || completing);
  function check() {
    if (completing) return;
    if (task.completedAt || matchMedia("(prefers-reduced-motion: reduce)").matches) { store.toggleDone(task); return; }
    completing = true;
    timer = setTimeout(() => { timer = undefined; completing = false; store.toggleDone(task); }, 700);
  }
  // leaving the view during the pulse must not lose the click
  onDestroy(() => { if (timer) { clearTimeout(timer); store.toggleDone(task); } });
  const dragged = $derived(store.dragId ? store.tasks.find((q) => q.id === store.dragId) : undefined);
  const listName = $derived(store.lists.find((l) => l.id === task.listId)?.name ?? "");
  const tags = $derived(store.tagsOf.get(task.id) ?? []);
  const who = $derived(store.sharedLists.has(task.listId) && task.assigneeId ? store.nameOf(task.listId, task.assigneeId) : "");
  const kids = $derived(store.kidCounts.get(task.id));
  const color = $derived(store.lists.find((l) => l.id === task.listId)?.color ?? "var(--accent)");
  const files = $derived(store.attachmentsOf(task.id).length);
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
  role="presentation" oncontextmenu={(e) => store.openMenu(e, taskMenu(task))} out:collapse|local style:--c={color} class:sel={store.selectedId === task.id} class:done={shown} class:sub={depth > 0}>
  <button class="check" class:on={shown} class:pulse={completing} role="checkbox" aria-checked={shown} aria-label={t("completed")} onclick={check}>
    {#if shown}<Icon name="check" size={14} />{/if}
  </button>
  <button class="body" title={reorder ? t("moveHint") : undefined} onclick={() => { store.shareListId = null; store.selectedId = task.id; }}
    onkeydown={(e) => { if (reorder && e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); store.nudge(task, e.key === "ArrowUp" ? -1 : 1); } }}>
    <span class="title">{#if task.priority}<b class="prio" aria-label={`${t("priority")}: ${t(`prio_${task.priority}` as never)}`}>{"!".repeat(task.priority)}</b>{/if}{task.title}</span>
    {#if showList || when || task.recurring || task.urgent || task.flagged || tags.length || who || kids || doneOn || files}
      <span class="meta">
        {#if doneOn}<span>{t("doneOn", doneOn)}</span>{/if}
        {#if when}<span class:late>{when}</span>{/if}
        {#if task.recurring}<span role="img" aria-label={t("repeat")}><Icon name="repeat" size={14} /></span>{/if}
        {#if kids}<span>{kids.done}/{kids.total}</span>{/if}
        {#if files}<span><Icon name="clip" size={14} />{files}</span>{/if}
        {#each tags as g (g.id)}<span class="tag" style:color={g.color ?? undefined}>#{g.name}</span>{/each}
        {#if showList}<span>{listName}</span>{/if}
        {#if who}<span>{who}</span>{/if}
        {#if task.urgent}<span class="urg"><Icon name="alarm" size={14} />{t("urgent")}</span>{/if}
        {#if task.flagged}<span class="flag" role="img" aria-label={t("flagged")} transition:pop|local><Icon name="flag" size={14} /></span>{/if}
      </span>
    {/if}
  </button>
</div>

<style>
  .row{display:flex;gap:0.75rem;align-items:flex-start;padding:0.625rem 0.5rem;border-bottom:1px solid var(--line);border-radius:10px}
  .row.dragging{opacity:.5}
  .row.over-top{box-shadow:0 -2px 0 var(--accent)}
  .row.over-bottom{box-shadow:0 2px 0 var(--accent)}
  .row.sub{margin-left:1.875rem}
  .row.sel{background:var(--sel)}
  @media (hover:hover) and (pointer:fine){.row:not(.sel):hover{background:color-mix(in srgb,var(--ink) 4%,transparent)}}
  .check{width:24px;height:24px;border-radius:50%;border:1.8px solid var(--check);flex:none;margin-top:1px;display:grid;place-items:center;color:#fff;transition:background-color 140ms ease,border-color 140ms ease,transform 120ms var(--ease-out)}
  .check.on{background:var(--c);border-color:var(--c)}
  .check{position:relative}
  /* the circle is small: a 44px square around it takes the click (Fitts), the layout stays */
  .check::before{content:"";position:absolute;inset:-10px}
  .check.pulse :global(.i){animation:check-pop 360ms cubic-bezier(.34,1.56,.64,1)}
  .check.pulse::after{content:"";position:absolute;inset:-2px;border-radius:50%;border:1.5px solid var(--c);pointer-events:none;animation:check-ring 500ms var(--ease-out) forwards}
  @keyframes check-pop{from{transform:scale(.3);opacity:0}to{transform:scale(1);opacity:1}}
  @keyframes check-ring{from{transform:scale(1);opacity:.7}to{transform:scale(1.9);opacity:0}}
  .check :global(.i){stroke-width:3}
  .body{flex:1;min-width:0;display:grid;gap:0.1875rem}
  .title{font-size:1rem;line-height:1.3;overflow-wrap:anywhere;transition:color 160ms ease}
  .done .title{color:var(--muted);text-decoration:line-through}
  .prio{color:var(--accent);margin-right:0.375rem}
  .meta{display:flex;flex-wrap:wrap;align-items:center;gap:0.25rem 0.625rem;font-size:0.8125rem;color:var(--muted)}
  .meta span{display:inline-flex;align-items:center;gap:0.25rem}
  .late{color:var(--red)}
  .urg{color:var(--pink);font-weight:600}
  .tag{color:var(--accent);font-weight:600}
  .flag{color:var(--orange)}
</style>
