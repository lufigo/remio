<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import type { Task } from "../lib/model";
  import { store } from "../lib/store.svelte";

  let { task }: { task: Task } = $props();
  // the parent remounts this component per task ({#key}), so drafts start from the task once
  // svelte-ignore state_referenced_locally
  let title = $state(task.title);
  // svelte-ignore state_referenced_locally
  let notes = $state(task.notes);
  const set = (f: Record<string, unknown>) => store.setFields(task, f);
  const listName = $derived(store.lists.find((l) => l.id === task.listId)?.name ?? "");

  function del() {
    if (confirm(t("confirmDeleteTask", task.title))) store.deleteTask(task);
  }
</script>

<aside class="detail" aria-label={t("detail")}>
  <div class="top">
    <span class="muted">{listName}</span>
    <button class="btn" onclick={() => (store.selectedId = null)}>{t("close")}</button>
  </div>

  <label class="field">{t("title")}
    <input bind:value={title} maxlength="1000"
      onblur={() => { const v = title.trim(); if (v && v !== task.title) set({ title: v }); else title = task.title; }}
      onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  </label>

  <label class="check"><input type="checkbox" checked={!!task.completedAt} onchange={() => store.toggleDone(task)} /> {t("completed")}</label>

  <label class="field">{t("notes")}
    <textarea rows="5" bind:value={notes} maxlength="20000" onblur={() => { if (notes !== task.notes) set({ notes }); }}></textarea>
  </label>

  <div class="two">
    <label class="field">{t("date")}
      <input type="date" value={task.remindDate ?? ""} onchange={(e) => {
        const v = e.currentTarget.value || null;
        set(v ? { remind_date: v } : { remind_date: null, remind_time: null });
      }} />
    </label>
    <label class="field">{t("time")}
      <input type="time" value={task.remindTime ?? ""} disabled={!task.remindDate} onchange={(e) => set({ remind_time: e.currentTarget.value || null })} />
    </label>
  </div>

  <label class="check"><input type="checkbox" checked={task.urgent} onchange={(e) => set({ urgent: e.currentTarget.checked })} /> {t("urgent")}</label>
  <label class="check"><input type="checkbox" checked={task.flagged} onchange={(e) => set({ flagged: e.currentTarget.checked })} /> {t("flagged")}</label>

  <label class="field">{t("priority")}
    <select value={String(task.priority)} onchange={(e) => set({ priority: Number(e.currentTarget.value) })}>
      {#each [0, 1, 2, 3] as p (p)}<option value={String(p)}>{t(`prio_${p}` as never)}</option>{/each}
    </select>
  </label>

  <button class="btn danger del" onclick={del}>{t("delete")}</button>
</aside>

<style>
  .detail{border-left:1px solid var(--line);padding:18px 20px;display:flex;flex-direction:column;gap:14px;overflow:auto;min-height:0;background:#fff}
  .top{display:flex;justify-content:space-between;align-items:center}
  .muted{color:var(--muted)}
  .field{display:grid;gap:4px;font-size:13px;color:var(--muted);font-weight:600}
  .field input,.field textarea,.field select{font-weight:400;color:var(--ink);font-size:15px}
  textarea{resize:vertical}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .check{display:flex;align-items:center;gap:8px}
  .check input{padding:0}
  .del{align-self:flex-start;margin-top:auto}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
</style>
