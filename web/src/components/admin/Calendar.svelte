<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../../lib/api";
  import { errText, ta } from "../../lib/admin";

  /** Calendar switches and limits for the whole server (D-096): ICS export, import size, calendars from outside. */
  type State = { ics_export: boolean; caldav_server: boolean; imip: boolean; free_busy: boolean; bookings: boolean; smtp: boolean; import_max_mb: number; import_hard_max_mb: number; external: boolean; subscriptions_max: number; refresh_min_min: number };
  let s = $state<State | null>(null);
  let error = $state("");
  const fail = (e: unknown) => (error = errText(e instanceof ApiError ? e.code : ""));
  onMount(() => { void api<State>("/admin/calendar").then((r) => (s = r)).catch(fail); });
  async function set(patch: Partial<State>) {
    error = "";
    try { s = await api<State>("/admin/calendar", { method: "PATCH", body: patch }); } catch (e) { fail(e); }
  }
  /** A number field commits on change, inside its bounds. */
  const num = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || min)));
  const REFRESH = [15, 30, 60, 180, 360, 720, 1440];
</script>

<h1>{ta("calendar")}</h1>
<p class="muted">{ta("calendarHint")}</p>
{#if error}<p class="msg" role="alert">{error}</p>{/if}
{#if s}
  <div class="grid2">
    <div class="card">
      <h3>{ta("calSharing")}</h3>
      <label class="sw"><span><b>{ta("calIcsExport")}</b><small>{ta("calIcsExportHint")}</small></span>
        <input type="checkbox" role="switch" checked={s.ics_export} onchange={(e) => void set({ ics_export: e.currentTarget.checked })} /></label>
      <label class="sw"><span><b>{ta("calCaldavServer")}</b><small>{ta("calCaldavServerHint")}</small></span>
        <input type="checkbox" role="switch" checked={s.caldav_server} onchange={(e) => void set({ caldav_server: e.currentTarget.checked })} /></label>
      <label class="sw"><span><b>{ta("calImip")}</b><small>{ta("calImipHint")}{#if !s.smtp}{" "}{ta("calImipNoSmtp")}{/if}</small></span>
        <input type="checkbox" role="switch" checked={s.imip} onchange={(e) => void set({ imip: e.currentTarget.checked })} /></label>
      <label class="sw"><span><b>{ta("calFreeBusy")}</b><small>{ta("calFreeBusyHint")}</small></span>
        <input type="checkbox" role="switch" checked={s.free_busy} onchange={(e) => void set({ free_busy: e.currentTarget.checked })} /></label>
      <label class="sw"><span><b>{ta("calBookings")}</b><small>{ta("calBookingsHint")}{#if !s.smtp}{" "}{ta("calImipNoSmtp")}{/if}</small></span>
        <input type="checkbox" role="switch" checked={s.bookings} onchange={(e) => void set({ bookings: e.currentTarget.checked })} /></label>
      <label class="row"><span><b>{ta("calImportMax")}</b><small>{ta("calImportMaxHint", String(s.import_hard_max_mb))}</small></span>
        <input type="number" min="1" max={s.import_hard_max_mb} value={s.import_max_mb} onchange={(e) => void set({ import_max_mb: num(e.currentTarget.value, 1, s!.import_hard_max_mb) })} /></label>
    </div>
    <div class="card">
      <h3>{ta("calExternal")}</h3>
      <label class="sw"><span><b>{ta("calExternalOn")}</b><small>{ta("calExternalHint")}</small></span>
        <input type="checkbox" role="switch" checked={s.external} onchange={(e) => void set({ external: e.currentTarget.checked })} /></label>
      <label class="row"><span><b>{ta("calSubsMax")}</b><small>{ta("calSubsMaxHint")}</small></span>
        <input type="number" min="0" max="200" value={s.subscriptions_max} disabled={!s.external} onchange={(e) => void set({ subscriptions_max: num(e.currentTarget.value, 0, 200) })} /></label>
      <label class="row"><span><b>{ta("calRefreshMin")}</b><small>{ta("calRefreshMinHint")}</small></span>
        <select value={s.refresh_min_min} disabled={!s.external} onchange={(e) => void set({ refresh_min_min: +e.currentTarget.value })}>
          {#each REFRESH as m (m)}<option value={m}>{m < 60 ? ta("minutes", String(m)) : m < 1440 ? ta("hours", String(m / 60)) : ta("day1")}</option>{/each}
        </select></label>
    </div>
  </div>
{/if}

<style>
  .sw,.row{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:0.5rem 0}
  .sw span,.row span{display:grid;gap:0.125rem}
  small{color:var(--muted);font-size:0.8125rem}
  .row input,.row select{width:7rem;flex:none}
  .row :disabled{opacity:.5}
</style>
