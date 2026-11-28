<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import Repeat from "./Repeat.svelte";
  import { fmtSize, type Task } from "../lib/model";
  import { store } from "../lib/store.svelte";

  let { task }: { task: Task } = $props();
  // the parent remounts this component per task ({#key}), so drafts start from the task once
  // svelte-ignore state_referenced_locally
  let title = $state(task.title);
  // svelte-ignore state_referenced_locally
  let notes = $state(task.notes);
  const set = (f: Record<string, unknown>) => store.setFields(task, f);
  const tags = $derived(store.tagsOf.get(task.id) ?? []);
  const known = $derived(store.tags.filter((g) => g.listId === task.listId));
  const kids = $derived(store.subtasks(task.id));
  const parent = $derived(task.parentId ? store.tasks.find((x) => x.id === task.parentId) : undefined);
  const shared = $derived(store.sharedLists.has(task.listId));
  const people = $derived(store.membersOf(task.listId));
  const files = $derived(store.attachmentsOf(task.id));
  let picker: HTMLInputElement | undefined = $state();
  let tagDraft = $state("");
  let subDraft = $state("");
  const listName = $derived(store.lists.find((l) => l.id === task.listId)?.name ?? "");

  function del() {
    if (confirm(t("confirmDeleteTask", task.title))) store.deleteTask(task);
  }
</script>

<aside class="detail" aria-label={t("detail")}>
  <div class="top">
    <span class="muted">{listName}</span>
    {#if parent}<button class="btn" onclick={() => (store.selectedId = parent.id)}>↑ {t("parentTask")}: {parent.title}</button>{/if}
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

  <label class="field">{t("early")}
    <select value={String(task.earlyOffset ?? "")} disabled={!task.remindDate} onchange={(e) => set({ early_offset_min: e.currentTarget.value ? Number(e.currentTarget.value) : null })}>
      {#each [["", t("early_none")], ["5", t("early_5")], ["10", t("early_10")], ["15", t("early_15")], ["30", t("early_30")], ["60", t("early_60")], ["120", t("early_120")], ["1440", t("early_1440")]] as [v, label] (v)}<option value={v}>{label}</option>{/each}
    </select>
  </label>

  <Repeat {task} />

  <label class="check"><input type="checkbox" checked={task.urgent} onchange={(e) => set({ urgent: e.currentTarget.checked })} /> {t("urgent")}</label>
  <label class="check"><input type="checkbox" checked={task.flagged} onchange={(e) => set({ flagged: e.currentTarget.checked })} /> {t("flagged")}</label>

  <label class="field">{t("priority")}
    <select value={String(task.priority)} onchange={(e) => set({ priority: Number(e.currentTarget.value) })}>
      {#each [0, 1, 2, 3] as p (p)}<option value={String(p)}>{t(`prio_${p}` as never)}</option>{/each}
    </select>
  </label>

  {#if shared && people.length}
    <label class="field">{t("assignee")}
      <select value={task.assigneeId ?? ""} onchange={(e) => set({ assignee_id: e.currentTarget.value || null })}>
        <option value="">{t("unassigned")}</option>
        {#each people as p (p.user_id)}<option value={p.user_id}>{p.display_name}</option>{/each}
      </select>
    </label>
  {/if}

  <div class="field">{t("tags")}
    <div class="chips">
      {#each tags as g (g.id)}<span class="chip">#{g.name}<button aria-label={`${t("removeTag")} ${g.name}`} onclick={() => store.removeTag(task, g.id)}>×</button></span>{/each}
    </div>
    <form onsubmit={(e) => { e.preventDefault(); store.addTag(task, tagDraft); tagDraft = ""; }}>
      <input bind:value={tagDraft} list="tags-{task.id}" placeholder={t("tagPh")} aria-label={t("tagPh")} maxlength="100" />
      <datalist id="tags-{task.id}">{#each known as g (g.id)}<option value={g.name}></option>{/each}</datalist>
    </form>
  </div>

  {#if !task.parentId}
    <div class="field">{t("subtasks")}
      {#each kids as k (k.id)}
        <div class="sub">
          <input type="checkbox" checked={!!k.completedAt} aria-label={t("completed")} onchange={() => store.toggleDone(k)} />
          <button class:done={!!k.completedAt} onclick={() => (store.selectedId = k.id)}>{k.title}</button>
        </div>
      {/each}
      <form onsubmit={(e) => { e.preventDefault(); const v = subDraft.trim(); if (v) store.addSubtask(task, v); subDraft = ""; }}>
        <input bind:value={subDraft} placeholder={t("addSubtask")} aria-label={t("addSubtask")} maxlength="1000" />
      </form>
    </div>
  {/if}

  <div class="field">{t("attachments")}
    {#each files as a (a.id)}
      <div class="file">
        {#if a.uploaded}<button class="fname" title={t("download")} onclick={() => void store.download(a)}>{a.filename}</button>
        {:else}<span class="fname">{a.filename} <i>{t("uploading")}</i></span>{/if}
        <span class="size">{fmtSize(a.size)}</span>
        <button class="x" aria-label={`${t("removeFile")} ${a.filename}`} onclick={() => store.removeAttachment(a)}>×</button>
      </div>
    {/each}
    <input type="file" hidden bind:this={picker} onchange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void store.upload(task, f); e.currentTarget.value = ""; }} />
    <button class="btn add" onclick={() => picker?.click()}>+ {t("addFile")}</button>
  </div>

  <button class="btn danger del" onclick={del}>{t("delete")}</button>
</aside>

<style>
  .detail{border-left:1px solid var(--line);padding:18px 20px;display:flex;flex-direction:column;gap:14px;overflow:auto;min-height:0;background:var(--bg)}
  .top{display:flex;justify-content:space-between;align-items:center}
  .muted{color:var(--muted)}
  .field{display:grid;gap:4px;font-size:13px;color:var(--muted);font-weight:600}
  .field input,.field textarea,.field select{font-weight:400;color:var(--ink);font-size:15px}
  textarea{resize:vertical}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .check{display:flex;align-items:center;gap:8px}
  .check input{padding:0}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{background:var(--fill);border-radius:999px;padding:2px 4px 2px 10px;font-weight:400;color:var(--accent);display:inline-flex;gap:4px}
  .sub{display:flex;align-items:center;gap:8px;font-weight:400;color:var(--ink);font-size:15px}
  .sub input{padding:0}
  .sub .done{color:var(--muted);text-decoration:line-through}
  .top{gap:8px}
  .file{display:flex;align-items:center;gap:8px;font-weight:400;color:var(--ink);font-size:15px}
  .fname{flex:1;min-width:0;overflow-wrap:anywhere;color:var(--accent)}
  .fname i{color:var(--muted);font-style:normal}
  .size{color:var(--muted);font-size:13px}
  .x{color:var(--muted);padding:0 4px}
  .add{justify-self:start}
  .del{align-self:flex-start;margin-top:auto}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
</style>
