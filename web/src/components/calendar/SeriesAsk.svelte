<script lang="ts">
  import { onMount } from "svelte";
  import { describeRule } from "../../lib/calcore";
  import { fmtDayInline } from "../../lib/calfmt";
  import { i18n, t } from "../../lib/i18n.svelte";
  import { exit } from "../../lib/motion";
  import { store } from "../../lib/store.svelte";
  import type { Scope } from "../../lib/series";

  /** Which occurrences a change of a series is for (D-103): "Just this one" is the default, Enter takes it, Esc cancels. */
  const a = $derived(store.calAsk!);
  const o = $derived(a.occ);
  const day = $derived(fmtDayInline((o.recurrenceId ?? o.start).slice(0, 10)));
  const moves = $derived(typeof a.patch.start === "string");
  const rule = $derived.by(() => { try { return o.master.rrule ? describeRule(o.master.rrule, o.master.start, o.master.startTz, i18n.lang) : ""; } catch { return ""; } });
  let first = $state<HTMLButtonElement>();
  onMount(() => first?.focus());
  function pick(s: Scope) {
    const x = a;
    store.calAsk = null;
    if (x.kind === "delete") store.deleteOcc(x.occ, s); else store.editOcc(x.occ, x.patch, s);
  }
  const OPTS = $derived([
    { s: "this" as Scope, label: t("scopeThis"), hint: a.kind === "delete" ? t("scopeThisDel", day) : t("scopeThisHint", day) },
    { s: "following" as Scope, label: t("scopeFollowing"), hint: a.kind === "delete" ? t("scopeFollowingDel", day) : t("scopeFollowingHint", day) },
    { s: "all" as Scope, label: t("scopeSeries"), hint: a.kind === "delete" ? t("scopeAllDel") : moves ? t("scopeAllMove") : t("scopeAllHint") },
  ]);
</script>

<div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) store.calAsk = null; }}
  onkeydown={(e) => { if (e.key === "Escape") { e.stopPropagation(); store.calAsk = null; } }}>
  <div class="dlg" out:exit={{ scale: 0.97 }} role="alertdialog" aria-modal="true" aria-labelledby="sa-t" aria-describedby="sa-d">
    <h2 id="sa-t">{a.kind === "delete" ? t("scopeDeleteTitle") : moves ? t("scopeMoveTitle") : t("scopeEditTitle")}</h2>
    <p id="sa-d">{o.ev.title || t("untitled")}{#if rule}{" · "}{rule}{/if}</p>
    <div class="opts">
      {#each OPTS as x, i (x.s)}
        {#if i === 0}
          <button bind:this={first} class="opt def" onclick={() => pick(x.s)}><b>{x.label}<kbd>↩</kbd></b><span>{x.hint}</span></button>
        {:else}
          <button class="opt" class:danger={a.kind === "delete" && x.s === "all"} onclick={() => pick(x.s)}><b>{x.label}</b><span>{x.hint}</span></button>
        {/if}
      {/each}
    </div>
    <button class="btn cancel" onclick={() => (store.calAsk = null)}>{t("cancel")}<kbd>esc</kbd></button>
  </div>
</div>

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.32);display:grid;place-items:center;z-index:20;transition:opacity 180ms var(--ease-out)}
  .dlg{background:var(--bg);border-radius:16px;padding:1.25rem;width:min(26rem,94vw);display:grid;gap:0.75rem;box-shadow:0 20px 48px rgba(0,0,0,.24)}
  h2{font-size:1.0625rem}
  p{font-size:0.8125rem;color:var(--muted);margin-top:-0.375rem}
  .opts{display:grid;gap:0.375rem}
  .opt{display:grid;gap:0.125rem;padding:0.625rem 0.75rem;border-radius:10px;background:var(--fill);text-align:left;transition:transform 120ms var(--ease-out),background-color 140ms ease}
  .opt:active{transform:scale(.98)}
  .opt.def{background:var(--accent);color:#fff}
  .opt.def span{color:color-mix(in srgb,#fff 82%,transparent)}
  .opt b{display:flex;justify-content:space-between;font-size:0.875rem}
  .opt span{font-size:0.75rem;color:var(--muted)}
  .opt.danger b{color:var(--red)}
  kbd{font:inherit;font-size:0.6875rem;opacity:.7;font-weight:500;margin-left:0.5rem}
  .cancel{justify-self:end;display:inline-flex;align-items:center}
</style>
