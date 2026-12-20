<script lang="ts">
  import { bk, DEFAULT_HOURS, type WeekHours } from "../../lib/bookings.svelte";
  import { viewerTz, addDays } from "../../lib/calendar";
  import { fmtWeekdayShort } from "../../lib/calfmt";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  /** Free time (WebRezVolno, D-108): which calendars make me busy, who sees it, and my working hours. */
  const a = $derived(bk.availability!);
  const cals = $derived(store.calendars.filter((c) => c.kind !== "holidays"));
  const zones = (() => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return [viewerTz()]; } })();
  const tz = $derived(a.timezone ?? viewerTz());
  const DAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;
  // 2024-01-01 was a Monday
  const dayName = (d: string) => fmtWeekdayShort(addDays("2024-01-01", +d - 1));

  function toggleCal(id: string, on: boolean) {
    const ids = on ? [...new Set([...a.calendar_ids, id])] : a.calendar_ids.filter((x) => x !== id);
    void bk.saveAvailability({ calendar_ids: ids });
  }
  /** One range per day here; a day with more ranges (from another client) keeps them until it is edited. */
  function setDay(d: (typeof DAYS)[number], range: [string, string] | null) {
    const h: WeekHours = { ...a.hours };
    if (range) h[d] = [range]; else delete h[d];
    void bk.saveAvailability({ hours: h });
  }
  function setTime(d: (typeof DAYS)[number], i: 0 | 1, v: string) {
    const cur = a.hours[d]?.[0] ?? ["09:00", "17:00"];
    const next: [string, string] = i === 0 ? [v, cur[1]] : [cur[0], v];
    if (next[0] < next[1]) setDay(d, next);
  }
</script>

<div class="ktb">
  <div class="ktt"><h1>{t("bk_freeTitle")}</h1><span>{t("bk_freeSub")}</span></div>
</div>

<div class="cols">
  <div>
    <div class="gl">{t("bk_free")}</div>
    <div class="grp">
      <label class="fld"><span class="l">{t("bk_freeOn")}<small>{t("bk_freeOnHint")}</small></span>
        <input class="sw" type="checkbox" role="switch" checked={a.enabled} onchange={(e) => void bk.saveAvailability({ enabled: e.currentTarget.checked })} /></label>
    </div>

    <div class="gl">{t("bk_counted")}</div>
    <div class="grp">
      {#each cals as c (c.id)}
        <label class="fld"><span class="l"><span class="kdm"><span class="kdot" style:--cc={c.color}></span>{c.name}</span>{#if c.role !== "owner"}<small>{t("calShared")}</small>{/if}</span>
          <input class="sw" type="checkbox" role="switch" aria-label={c.name} disabled={!a.enabled} checked={a.calendar_ids.includes(c.id)} onchange={(e) => toggleCal(c.id, e.currentTarget.checked)} /></label>
      {/each}
    </div>
    <p class="note">{a.enabled ? t("bk_countedHint") : t("bk_countedOff")}</p>

    <div class="gl">{t("bk_whoSees")}</div>
    <div class="grp">
      <label class="fld"><span class="l">{t("bk_findAtOthers")}<small>{t("bk_defaultNobody")}</small></span>
        <select value={a.visibility} disabled={!a.enabled || !a.free_busy_allowed} onchange={(e) => void bk.saveAvailability({ visibility: e.currentTarget.value as "nobody" | "instance" })}>
          <option value="nobody">{t("bk_visNobody")}</option><option value="instance">{t("bk_visInstance")}</option>
        </select></label>
    </div>
    <p class="note">{a.free_busy_allowed ? t("bk_whoSeesHint") : t("bk_freeBusyOff")}</p>
  </div>

  <div>
    <div class="gl">{t("bk_hours")}</div>
    <div class="grp">
      {#each DAYS as d (d)}
        {@const r = a.hours[d]}
        <div class="fld day">
          <label class="l dn"><input type="checkbox" checked={!!r?.length} onchange={(e) => setDay(d, e.currentTarget.checked ? (DEFAULT_HOURS["1"]![0]!) : null)} />{dayName(d)}</label>
          {#if r?.length}
            <span class="v">
              <input type="time" step="900" aria-label={`${dayName(d)}: ${t("calStarts")}`} value={r[0]![0]} onchange={(e) => setTime(d, 0, e.currentTarget.value)} />
              –
              <input type="time" step="900" aria-label={`${dayName(d)}: ${t("calEnds")}`} value={r[0]![1]} onchange={(e) => setTime(d, 1, e.currentTarget.value)} />
              {#if r.length > 1}<small>+{r.length - 1}</small>{/if}
            </span>
          {:else}<span class="v">{t("bk_dayOff")}</span>{/if}
        </div>
      {/each}
      <label class="fld"><span class="l">{t("bk_zone")}</span>
        <select value={tz} onchange={(e) => void bk.saveAvailability({ timezone: e.currentTarget.value })}>
          {#each zones.includes(tz) ? zones : [tz, ...zones] as z (z)}<option value={z}>{z}</option>{/each}
        </select></label>
    </div>
    <p class="note">{t("bk_hoursHint")}</p>

    <div class="gl">{t("bk_pages")}</div>
    <div class="grp">
      <button class="fld" onclick={() => store.go({ kind: "bookings", page: "home", id: null })}>
        <span class="l">{t("bk_types")}</span><span class="v">{bk.types.filter((x) => x.mine).length}<Icon name="chev" size={16} /></span></button>
      <button class="fld" onclick={() => store.go({ kind: "bookings", page: "home", id: null })}>
        <span class="l">{t("bk_pendingTitle")}</span><span class="v">{#if bk.pending.length}<span class="tag wait">{bk.pending.length}</span>{:else}0{/if}<Icon name="chev" size={16} /></span></button>
    </div>
    <p class="note">{bk.available ? t("bk_pagesHint") : t("bk_unavailable")}</p>
  </div>
</div>

<style>
  button.fld{width:100%;text-align:left}
  .grp .fld.day > .dn{display:flex;align-items:center;gap:0.625rem}
  .day input[type=time]{width:6.5rem;padding:0.25rem 0.375rem}
  select{max-width:15rem}
</style>
