<script lang="ts">
  import { bk } from "../../lib/bookings.svelte";
  import { viewerTz } from "../../lib/calendar";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import WorkHours from "./WorkHours.svelte";

  /** Free time (WebRezVolno, D-108): which calendars make me busy, who sees it, and my working hours. */
  const a = $derived(bk.availability!);
  const cals = $derived(store.calendars.filter((c) => c.kind !== "holidays"));
  const zones = (() => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return [viewerTz()]; } })();
  const tz = $derived(a.timezone ?? viewerTz());
  function toggleCal(id: string, on: boolean) {
    const ids = on ? [...new Set([...a.calendar_ids, id])] : a.calendar_ids.filter((x) => x !== id);
    void bk.saveAvailability({ calendar_ids: ids });
  }
</script>

<div class="ktb">
  <h1>{t("bk_freeTitle")}</h1>
</div>

<div class="ft">
  <div>
    <p class="note">{t("bk_saveNow")}</p>
    <div class="grp">
      <label class="fld"><span class="l">{t("bk_freeOn")}</span>
        <input class="sw" type="checkbox" role="switch" checked={a.enabled} onchange={(e) => void bk.saveAvailability({ enabled: e.currentTarget.checked })} /></label>
    </div>
    <p class="note">{t("bk_freeOnHint")}</p>

    <div class="gl">{t("bk_counted")}</div>
    <div class="grp">
      {#each cals as c (c.id)}
        <label class="fld"><input type="checkbox" style:accent-color={c.color.startsWith("#") ? c.color : null} disabled={!a.enabled} checked={a.calendar_ids.includes(c.id)} onchange={(e) => toggleCal(c.id, e.currentTarget.checked)} />
          <span class="l">{c.name}{#if c.role !== "owner"}<small>{t("calShared")}</small>{/if}</span></label>
      {/each}
    </div>
    <p class="note">{a.enabled ? t("bk_countedHint") : t("bk_countedOff")}</p>

    <div class="grp">
      <label class="fld"><span class="l">{t("bk_whoSees")}</span>
        <select value={a.visibility} disabled={!a.enabled || !a.free_busy_allowed} onchange={(e) => void bk.saveAvailability({ visibility: e.currentTarget.value as "nobody" | "instance" })}>
          <option value="nobody">{t("bk_visNobody")}</option><option value="instance">{t("bk_visInstance")}</option>
        </select></label>
    </div>
    <p class="note">{a.free_busy_allowed ? t("bk_whoSeesHint") : t("bk_freeBusyOff")}</p>
  </div>

  <div>
    <div class="gl">{t("bk_hours")}</div>
    <div class="grp">
      <WorkHours hours={a.hours} onchange={(hours) => void bk.saveAvailability({ hours })} />
      <label class="fld zone"><span class="l">{t("bk_zone")}</span>
        <select value={tz} onchange={(e) => void bk.saveAvailability({ timezone: e.currentTarget.value })}>
          {#each zones.includes(tz) ? zones : [tz, ...zones] as z (z)}<option value={z}>{z}</option>{/each}
        </select></label>
    </div>
    <p class="note">{t("bk_drag", tz)} {t("bk_hoursHint")}</p>
    {#if !bk.available}<p class="note">{t("bk_unavailable")}</p>{/if}
  </div>
</div>

<style>
  .ft{display:grid;grid-template-columns:minmax(0,19rem) minmax(0,1fr);gap:0 1.25rem;align-items:start}
  @container (max-width:44rem){.ft{grid-template-columns:minmax(0,1fr)}}
  .zone{border-top:1px solid var(--line)}
  select{max-width:14rem}
  input[type=checkbox]:not(.sw){flex:none;width:1rem;height:1rem;padding:0;accent-color:var(--accent)}
</style>
