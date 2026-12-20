<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import Icon from "./Icon.svelte";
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
  const list = $derived(store.lists.find((l) => l.id === task.listId));
  const listName = $derived(list?.name ?? "");
  const dayLabel = $derived(task.remindDate === store.today ? t("today") : (task.remindDate ?? ""));

  const del = () => store.deleteTask(task);
  /** Events made from this task or linked to it (D-095, D-101). */
  const events = $derived(store.linksOf("task", task.id).filter((l) => l.type === "event").map((l) => store.recs.event[l.id]!).filter(Boolean));
  function openEvent(id: string, start: string) {
    store.go({ kind: "calendar", mode: "week", date: start.slice(0, 10) });
    store.calSel = { id, rid: null };
  }
</script>

<aside class="detail" aria-label={t("detail")}>
  <div class="top">
    <span class="muted">{listName}</span>
    {#if parent}<button class="btn sm" onclick={() => (store.selectedId = parent.id)}><Icon name="up" size={14} /> {t("parentTask")}: {parent.title}</button>{/if}
    <button class="btn sm" onclick={() => (store.selectedId = null)}>{t("close")}</button>
  </div>

  <div class="d-title">
    <input class="t1" aria-label={t("title")} bind:value={title} maxlength="1000"
      onblur={() => { const v = title.trim(); if (v && v !== task.title) set({ title: v }); else title = task.title; }}
      onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    <textarea class="t2" rows="3" aria-label={t("notes")} placeholder={t("notes")} bind:value={notes} maxlength="20000" onblur={() => { if (notes !== task.notes) set({ notes }); }}></textarea>
  </div>

  <div class="gl">{t("dateTime")}</div>
  <div class="grp">
    <div class="fld"><Icon name="cal" /><span class="l">{t("date")}{#if task.remindDate}<span class="s2">{dayLabel}</span>{/if}</span>
      <span class="v">
        {#if task.remindDate}<input type="date" aria-label={t("date")} value={task.remindDate} onchange={(e) => {
          const v = e.currentTarget.value || null;
          set(v ? { remind_date: v } : { remind_date: null, remind_time: null });
        }} />{/if}
        <input class="sw" type="checkbox" role="switch" aria-label={t("date")} checked={!!task.remindDate}
          onchange={(e) => set(e.currentTarget.checked ? { remind_date: store.today } : { remind_date: null, remind_time: null })} />
      </span></div>
    <div class="fld"><Icon name="clock" /><span class="l">{t("time")}{#if task.remindTime}<span class="s2">{task.remindTime}</span>{/if}</span>
      <span class="v">
        {#if task.remindTime}<input type="time" aria-label={t("time")} value={task.remindTime} onchange={(e) => set({ remind_time: e.currentTarget.value || null })} />{/if}
        <input class="sw" type="checkbox" role="switch" aria-label={t("time")} disabled={!task.remindDate} checked={!!task.remindTime}
          onchange={(e) => set({ remind_time: e.currentTarget.checked ? "09:00" : null })} />
      </span></div>
    <div class="fld"><Icon name="alarm" /><span class="l">{t("urgent")}</span>
      <span class="v"><input class="sw" type="checkbox" role="switch" aria-label={t("urgent")} checked={task.urgent} onchange={(e) => set({ urgent: e.currentTarget.checked })} /></span></div>
  </div>
  <p class="note">{t("urgentNote")}</p>

  <div class="gl">{t("repeatLabel")}</div>
  <div class="grp">
    <Repeat {task} />
    <div class="fld"><Icon name="bell" /><span class="l">{t("early")}</span>
      <select class="v" value={String(task.earlyOffset ?? "")} aria-label={t("early")} disabled={!task.remindDate} onchange={(e) => set({ early_offset_min: e.currentTarget.value ? Number(e.currentTarget.value) : null })}>
        {#each [["", t("early_none")], ["5", t("early_5")], ["10", t("early_10")], ["15", t("early_15")], ["30", t("early_30")], ["60", t("early_60")], ["120", t("early_120")], ["1440", t("early_1440")]] as [v, label] (v)}<option value={v}>{label}</option>{/each}
      </select></div>
  </div>

  <div class="gl">{t("organisation")}</div>
  <div class="grp">
    <div class="fld"><Icon name="list" /><span class="l">{t("list")}</span><span class="v"><i class="dot" style:background={list?.color ?? "var(--accent)"}></i>{listName}</span></div>
    <div class="fld tagsrow"><Icon name="hash" /><span class="l">{t("tags")}</span>
      <span class="v wrap">
        {#each tags as g (g.id)}<span class="chip">#{g.name}<button aria-label={`${t("removeTag")} ${g.name}`} onclick={() => store.removeTag(task, g.id)}><Icon name="close" size={12} /></button></span>{/each}
        <form onsubmit={(e) => { e.preventDefault(); store.addTag(task, tagDraft); tagDraft = ""; }}>
          <input bind:value={tagDraft} list="tags-{task.id}" placeholder={t("tagPh")} aria-label={t("tagPh")} maxlength="100" />
          <datalist id="tags-{task.id}">{#each known as g (g.id)}<option value={g.name}></option>{/each}</datalist>
        </form>
      </span></div>
    <div class="fld"><Icon name="flag" /><span class="l">{t("flagged")}</span>
      <span class="v"><input class="sw" type="checkbox" role="switch" aria-label={t("flagged")} checked={task.flagged} onchange={(e) => set({ flagged: e.currentTarget.checked })} /></span></div>
    <div class="fld"><Icon name="exclam" /><span class="l">{t("priority")}</span>
      <select class="v" value={String(task.priority)} aria-label={t("priority")} onchange={(e) => set({ priority: Number(e.currentTarget.value) })}>
        {#each [0, 1, 2, 3] as p (p)}<option value={String(p)}>{t(`prio_${p}` as never)}</option>{/each}
      </select></div>
    {#if shared && people.length}
      <div class="fld"><Icon name="person" /><span class="l">{t("assignee")}</span>
        <select class="v" value={task.assigneeId ?? ""} aria-label={t("assignee")} onchange={(e) => set({ assignee_id: e.currentTarget.value || null })}>
          <option value="">{t("unassigned")}</option>
          {#each people as p (p.user_id)}<option value={p.user_id}>{p.display_name}</option>{/each}
        </select></div>
    {/if}
    <div class="fld"><Icon name="check" /><span class="l">{t("completed")}</span>
      <span class="v"><input class="sw" type="checkbox" role="switch" aria-label={t("completed")} checked={!!task.completedAt} onchange={() => store.toggleDone(task)} /></span></div>
  </div>

  {#if !task.parentId}
    <div class="gl">{t("subtasks")}</div>
    <div class="grp">
      {#each kids as k (k.id)}
        <div class="sub-row">
          <input type="checkbox" checked={!!k.completedAt} aria-label={t("completed")} onchange={() => store.toggleDone(k)} />
          <button class:done={!!k.completedAt} onclick={() => (store.selectedId = k.id)}>{k.title}</button>
        </div>
      {/each}
      <form class="sub-row" onsubmit={(e) => { e.preventDefault(); const v = subDraft.trim(); if (v) store.addSubtask(task, v); subDraft = ""; }}>
        <Icon name="plus" size={16} />
        <input class="plain" bind:value={subDraft} placeholder={t("addSubtask")} aria-label={t("addSubtask")} maxlength="1000" />
      </form>
    </div>
  {/if}

  <div class="gl">{t("attachments")}</div>
  <div class="grp">
    {#each files as a (a.id)}
      <div class="fld file">
        <Icon name="clip" size={18} />
        {#if a.uploaded}<button class="fname" title={t("download")} onclick={() => void store.download(a)}>{a.filename}</button>
        {:else}<span class="fname">{a.filename} <i>{t("uploading")}</i></span>{/if}
        <span class="size">{fmtSize(a.size)}</span>
        <button class="x" aria-label={`${t("removeFile")} ${a.filename}`} onclick={() => store.removeAttachment(a)}><Icon name="close" size={16} /></button>
      </div>
    {/each}
    <input type="file" hidden bind:this={picker} onchange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void store.upload(task, f); e.currentTarget.value = ""; }} />
    <button class="fld addfile" onclick={() => picker?.click()}><Icon name="image" />{t("addAttachment")}</button>
  </div>

  <div class="gl">{t("modCalendar")}</div>
  <div class="grp">
    {#each events as e (e.id)}
      {@const start = String(e.fields.start?.v ?? "")}
      <button class="fld" onclick={() => openEvent(e.id, start)}><Icon name="cal" /><span class="l">{String(e.fields.title?.v ?? "") || t("untitled")}<span class="s2">{start.length === 10 ? start : start.replace("T", " ").slice(0, 16)}</span></span></button>
    {/each}
    <button class="fld addfile" onclick={() => store.convertTaskToEvent(task)}><Icon name="calplus" />{t("calToEvent")}</button>
  </div>

  <button class="btn danger del" onclick={del}>{t("delete")}</button>
</aside>

<style>
  .detail{border-left:1px solid var(--line);background:var(--side);padding:1rem 1rem 1.75rem;display:flex;flex-direction:column;overflow:auto;min-height:0}
  .detail > :global(*){flex:none}
  .top{display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.75rem;font-size:0.8125rem}
  .muted{color:var(--muted)}
  .d-title{background:var(--bg);border-radius:18px;padding:0.875rem 1rem}
  .d-title input,.d-title textarea{border:0;background:none;width:100%;padding:0;border-radius:0}
  .t1{font-size:1.3125rem;font-weight:700;letter-spacing:-.02em;padding-bottom:0.625rem!important;border-bottom:1px solid var(--line)!important}
  .t2{font-size:0.875rem;margin-top:0.625rem;color:var(--ink);resize:vertical}
  .gl{font-size:0.75rem;font-weight:600;color:var(--muted);margin:1rem 0.5rem 0.375rem}
  .grp{background:var(--bg);border-radius:18px;overflow:hidden}
  .fld{display:flex;align-items:center;gap:0.75rem;padding:0.6875rem 1rem;min-height:50px;font-size:0.9375rem;width:100%}
  .fld+.fld,.grp > :global(* + .fld),.grp > :global(.rep + .fld){border-top:1px solid var(--line)}
  .fld :global(.i){color:var(--muted)}
  .l{display:flex;flex-direction:column}
  .s2{font-size:0.75rem;color:var(--accent);margin-top:1px}
  .v{margin-left:auto;color:var(--muted);display:flex;align-items:center;gap:0.5rem;font-size:0.875rem;text-align:right}
  .v.wrap{flex-wrap:wrap;justify-content:flex-end}
  select.v,.v input[type=date],.v input[type=time]{border:0;background:none;padding:0;color:var(--muted);font-size:0.875rem;text-align:right;width:auto;min-width:0;cursor:pointer}
  .dot{width:12px;height:12px;border-radius:50%;flex:none}
  .note{font-size:0.75rem;color:var(--muted);margin:0.375rem 0.625rem 0;line-height:1.4}
  /* switch: a real checkbox, so keyboard and screen readers keep working */
  .sw{appearance:none;-webkit-appearance:none;width:46px;height:28px;border-radius:99px;background:var(--fill);position:relative;flex:none;padding:0;border:0;cursor:pointer;transition:background-color 180ms var(--ease-out)}
  .sw::after{content:"";position:absolute;left:2px;top:2px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform 180ms var(--ease-out)}
  .sw:checked{background:var(--accent)}
  .sw:checked::after{transform:translateX(18px)}
  .sw:disabled{opacity:.4;cursor:default}
  .tagsrow{align-items:flex-start}
  .tagsrow .v form{display:contents}
  .tagsrow input{border:0;background:none;padding:0;width:96px;font-size:0.875rem;text-align:right}
  .chip{background:var(--fill);border-radius:99px;padding:2px 0.25rem 2px 0.625rem;font-size:0.8125rem;font-weight:600;color:var(--accent);display:inline-flex;gap:0.25rem}
  .sub-row{display:flex;align-items:center;gap:0.625rem;padding:0.5625rem 1rem;font-size:0.875rem}
  .sub-row+.sub-row{border-top:1px solid var(--line)}
  .sub-row input[type=checkbox]{padding:0}
  .sub-row .done{color:var(--muted);text-decoration:line-through}
  .plain{border:0;background:none;padding:0;flex:1}
  .file{font-size:0.875rem}
  .fname{flex:1;min-width:0;overflow-wrap:anywhere;color:var(--accent);text-align:left}
  .fname i{color:var(--muted);font-style:normal}
  .size{color:var(--muted);font-size:0.8125rem}
  .x{color:var(--muted);padding:0 0.25rem}
  .addfile{color:var(--accent);text-align:left}
  .addfile :global(.i){color:var(--accent)}
  .del{align-self:flex-start;margin-top:1.25rem}
  @media (prefers-reduced-motion:reduce){.sw,.sw::after{transition:none}}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
</style>
