<script lang="ts">
  import { onMount } from "svelte";
  import { fmtDayLong, fmtTime } from "../../lib/calfmt";
  import { instantOf } from "../../lib/calendar";
  import { t } from "../../lib/i18n.svelte";
  import { exit } from "../../lib/motion";
  import { store, type ImportPreview } from "../../lib/store.svelte";

  /** The preview of a .ics import (D-093): nothing is written until Import; updates go by UID. */
  const imp = $derived(store.calImport!);
  const targets = $derived(store.calendars.filter((c) => (c.role === "owner" || c.role === "write") && c.kind === "local"));
  let calendarId = $state(store.calImport?.calendarId ?? "");
  let preview = $state<ImportPreview | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);
  let seq = 0;

  async function load(id: string) {
    const mine = ++seq;
    preview = null; error = null;
    try { const p = await store.importPreview(id, imp.ics); if (mine === seq) preview = p; }
    catch (e) { if (mine === seq) error = (e as { code?: string }).code === "invalid_ics" ? t("calImportInvalid") : (e as { code?: string }).code === "too_large" ? t("calImportTooLarge") : t("calImportFailed"); }
  }
  $effect(() => { if (calendarId) void load(calendarId); });
  let first = $state<HTMLButtonElement>();
  onMount(() => first?.focus());

  async function go() {
    busy = true;
    const ok = await store.importIcs(calendarId, imp.ics);
    busy = false;
    if (ok) store.calImport = null;
  }
  const close = () => { store.calImport = null; };
  const when = (i: ImportPreview["items"][number]) => i.start.length === 10 ? fmtDayLong(i.start) : `${fmtDayLong(i.start.slice(0, 10))} ${fmtTime(instantOf(i.start, i.start_tz))}`;
  const total = $derived(preview ? preview.counts.new + preview.counts.changed : 0);
</script>

<div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) close(); }}
  onkeydown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
  <div class="dlg" out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-labelledby="imp-t">
    <h2 id="imp-t">{t("calImportTitle")}</h2>
    <p class="file">{imp.name}</p>
    <label class="fld"><span>{t("calImportInto")}</span>
      <select bind:value={calendarId}>{#each targets as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    {#if error}<p class="err" role="alert">{error}</p>
    {:else if !preview}<p class="hint" aria-live="polite">{t("calImportReading")}</p>
    {:else}
      <p class="counts" aria-live="polite">
        {t("calImportCounts", String(preview.counts.new), String(preview.counts.changed), String(preview.counts.same))}
      </p>
      {#if preview.items.length}
        <ul class="items">
          {#each preview.items.filter((i) => i.status !== "same").slice(0, 50) as i (`${i.uid}|${i.recurrence_id}`)}
            <li><span class="tag" class:chg={i.status === "changed"}>{i.status === "new" ? t("calImportNew") : t("calImportChanged")}</span>
              <span class="tt">{i.title || t("untitled")}</span><span class="wh">{when(i)}</span></li>
          {/each}
        </ul>
      {/if}
      {#if preview.warnings.length}
        <details><summary>{t("calImportWarnings", String(preview.warnings.length))}</summary>
          <ul class="warn">{#each preview.warnings.slice(0, 50) as w, k (k)}<li>{w.message}</li>{/each}</ul></details>
      {/if}
      <p class="hint">{t("calImportHint")}</p>
    {/if}
    <div class="acts">
      <button bind:this={first} class="btn" onclick={close}>{t("cancel")}</button>
      <button class="btn primary" disabled={!preview || !total || busy} onclick={() => void go()}>{t("calImportGo", String(total))}</button>
    </div>
  </div>
</div>

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.32);display:grid;place-items:center;z-index:20;transition:opacity 180ms var(--ease-out)}
  .dlg{background:var(--bg);border-radius:16px;padding:1.25rem;width:min(30rem,94vw);max-height:86vh;display:grid;gap:0.625rem;grid-template-rows:auto;overflow:auto;box-shadow:0 20px 48px rgba(0,0,0,.24)}
  h2{font-size:1.0625rem}
  .file{font-size:0.8125rem;color:var(--muted);margin-top:-0.375rem;word-break:break-all}
  .fld{display:grid;grid-template-columns:7rem 1fr;align-items:center;gap:0.5rem;font-size:0.8125rem}
  .fld span{color:var(--muted)}
  .counts{font-size:0.875rem;font-weight:600}
  .items{list-style:none;margin:0;padding:0;max-height:14rem;overflow:auto;border-radius:10px;background:var(--fill)}
  .items li{display:grid;grid-template-columns:auto 1fr auto;gap:0.5rem;align-items:center;padding:0.375rem 0.625rem;font-size:0.8125rem}
  .items li+li{border-top:1px solid var(--line)}
  .tag{font-size:0.6875rem;font-weight:600;border-radius:99px;padding:1px 0.5rem;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent)}
  .tag.chg{background:var(--fill);color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
  .tt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .wh{font-size:0.75rem;color:var(--muted);white-space:nowrap}
  details{font-size:0.8125rem}
  summary{cursor:pointer;color:var(--muted)}
  .warn{margin:0.375rem 0 0;padding-left:1.25rem;font-size:0.75rem;color:var(--muted);max-height:8rem;overflow:auto}
  .hint{font-size:0.75rem;color:var(--muted);line-height:1.4}
  .err{font-size:0.8125rem;color:var(--red)}
  .acts{display:flex;justify-content:flex-end;gap:0.5rem}
</style>
