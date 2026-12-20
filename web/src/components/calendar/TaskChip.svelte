<script lang="ts">
  import type { TaskOcc } from "../../lib/calendar";
  import { fmtTime } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import { grab, TASK_MIME } from "./dnd";

  /** A task in the calendar layer (D-094): the circle completes it at once (a completed task stays, struck through), the title opens it, dragging moves its date. */
  let { item, time = true }: { item: TaskOcc; time?: boolean } = $props();
  const x = $derived(item.task);
  const done = $derived(!!x.completedAt);
  let pulse = $state(false);
  function check() {
    if (!done) { pulse = true; setTimeout(() => (pulse = false), 500); }
    store.toggleDone(x);
  }
  function open() { store.calDraft = null; store.calSel = null; store.calShareId = null; store.selectedId = x.id; }
  const label = $derived(`${t("task")}: ${x.title || t("untitled")}, ${item.listName}${item.time ? `, ${fmtTime(item.startMs)}` : ""}${done ? `, ${t("completed")}` : ""}`);
</script>

<div class="tk" class:done class:sel={store.selectedId === x.id} style:--lc={item.color} draggable="true" role="group" aria-label={label}
  onpointerdown={(e) => e.stopPropagation()}
  ondragstart={(e) => { grab.y = e.clientY - (e.currentTarget as HTMLElement).getBoundingClientRect().top; e.dataTransfer?.setData(TASK_MIME, x.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"; }}>
  <button class="ck" class:pulse role="checkbox" aria-checked={done} aria-label={t("completed")} onclick={check}>{#if done}<Icon name="check" size={9} />{/if}</button>
  <button class="tt" onclick={open}>{x.title || t("untitled")}</button>
  {#if time && item.time}<small>{fmtTime(item.startMs)}</small>{/if}
</div>

<style>
  .tk{display:flex;align-items:center;gap:0.3125rem;min-width:0;height:100%;padding:0 0.3125rem;border-radius:5px;font-size:0.71875rem;background:var(--bg);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--lc) 45%,transparent);cursor:grab}
  .tk.sel{box-shadow:inset 0 0 0 2px var(--lc)}
  .ck{position:relative;width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--lc);display:grid;place-items:center;flex:none;color:#fff;transition:transform 120ms var(--ease-out)}
  /* the circle is small, its target is not */
  .ck::before{content:"";position:absolute;inset:-6px}
  .ck:active{transform:scale(.85)}
  .done .ck{background:var(--lc)}
  .ck.pulse :global(.i){animation:tk-pop 360ms cubic-bezier(.34,1.56,.64,1)}
  .ck.pulse::after{content:"";position:absolute;inset:-2px;border-radius:50%;border:1.5px solid var(--lc);pointer-events:none;animation:tk-ring 500ms var(--ease-out) forwards}
  @keyframes tk-pop{from{transform:scale(.3);opacity:0}to{transform:scale(1);opacity:1}}
  @keyframes tk-ring{from{transform:scale(1);opacity:.7}to{transform:scale(1.9);opacity:0}}
  @media (prefers-reduced-motion:reduce){.ck.pulse :global(.i){animation:none}.ck.pulse::after{animation:none;opacity:0}}
  .tt{flex:1;min-width:0;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:500;cursor:inherit}
  .done .tt{text-decoration:line-through;color:var(--muted)}
  small{color:var(--muted);font-variant-numeric:tabular-nums;flex:none}
  /* a narrow column keeps the title, the time is where the row sits */
  @container (max-width:6.5rem){small{display:none}}
</style>
