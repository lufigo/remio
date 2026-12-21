<script lang="ts">
  import { onMount } from "svelte";
  import { bk } from "../../lib/bookings.svelte";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import BookingHome from "./BookingHome.svelte";
  import BookingRequest from "./BookingRequest.svelte";
  import BookingTypeEdit from "./BookingTypeEdit.svelte";
  import FreeTime from "./FreeTime.svelte";
  import Icon from "../Icon.svelte";

  /** Free time and booking pages (WebRezVolno, WebRezTypy, WebRezTyp, WebRezZadost; D-108). */
  onMount(() => { void store.openCalendar(); void bk.load(); });
  const v = $derived(store.view.kind === "bookings" ? store.view : { kind: "bookings" as const, page: "home" as const, id: null });
</script>

<main class="main kmain bkm" class:split={v.page === "type"} aria-label={t("bk_title")}>
  <div class="page">
    {#if v.page === "free"}<button class="kback" onclick={() => store.backToCalendar()}><Icon name="chevleft" size={16} />{t("modCalendar")}</button>{/if}
    {#if bk.error && !bk.loaded}
      <p class="err">{t("bk_loadErr")} <button class="btn" onclick={() => void bk.load()}>{t("retry")}</button></p>
    {:else if !bk.loaded || !store.calReady}
      <div class="loading" aria-busy="true"></div>
    {:else}
      {#key v.page === "request" ? v.id : v.page === "free"}
        <div class="kbody">
          {#if v.page === "free"}<FreeTime />
          {:else if v.page === "request"}<BookingRequest id={v.id} />
          {:else}<BookingHome />{/if}
        </div>
      {/key}
    {/if}
  </div>
  {#if v.page === "type" && bk.loaded && store.calReady}
    <aside class="side" aria-label={t("bk_typeSub")}>{#key v.id}<BookingTypeEdit id={v.id} />{/key}</aside>
  {/if}
</main>

<style>
  .kmain{position:relative;display:flex;min-width:0;min-height:0;overflow:hidden}
  .page{flex:1;min-width:0;display:flex;flex-direction:column;padding:0.875rem 1.25rem 1.5rem;overflow:auto;container-type:inline-size}
  .side{width:23rem;flex:none;border-left:1px solid var(--line);background:var(--side);overflow:auto;padding:0.875rem 1rem 1.75rem}
  @media (max-width:1100px){.split .page{display:none}.side{width:100%;border-left:0}}
  .kbody{display:flex;flex-direction:column;gap:0.25rem;width:100%;max-width:58rem;margin:0 auto;transition:opacity 160ms var(--ease-out)}
  @starting-style{.kbody{opacity:0}}
  .err{color:var(--muted);display:flex;gap:0.75rem;align-items:center;padding:2rem 0}
  .loading{flex:1}
  @media (max-width:760px){.page{padding:0.75rem}}

  /* shared by the booking pages, after the calendar's toolbar and the settings groups of the design */
  .bkm :global(.ktb){display:flex;align-items:center;gap:0.75rem;padding-bottom:0.875rem;flex-wrap:wrap}
  .bkm :global(.ktt){display:flex;flex-direction:column;margin-right:auto;line-height:1.3;min-width:0}
  .bkm :global(h1){font-size:1.25rem;font-weight:700;letter-spacing:-.02em;margin-right:auto}
  .bkm :global(.ktt span){font-size:0.8125rem;color:var(--muted)}
  .bkm :global(.kback){display:inline-flex;align-items:center;gap:0.25rem;color:var(--accent);font-weight:600;font-size:0.875rem;margin-bottom:0.25rem;align-self:flex-start}
  .bkm :global(.cols){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 1.75rem;max-width:68rem}
  @container (max-width:52rem){.bkm :global(.cols){grid-template-columns:minmax(0,1fr)}}
  .bkm :global(.gl){font-size:0.8125rem;font-weight:600;color:var(--muted);margin:1rem 0.25rem 0.375rem}
  .bkm :global(.grp){background:var(--bg);border:1px solid var(--line);border-radius:14px;overflow:hidden}
  .bkm :global(.fld){display:flex;align-items:center;gap:0.75rem;min-height:2.875rem;padding:0.5rem 0.875rem;font-size:0.9375rem}
  .bkm :global(.fld + .fld){border-top:1px solid var(--line)}
  .bkm :global(.fld > .l){flex:1;min-width:0;display:grid;gap:0.0625rem}
  .bkm :global(.fld > .l small){color:var(--muted);font-size:0.8125rem}
  .bkm :global(.fld input:not([type=checkbox])),.bkm :global(.fld select),.bkm :global(.fld textarea){font:inherit;color:inherit}
  .bkm :global(.fld .v){display:flex;align-items:center;gap:0.5rem;color:var(--muted)}
  .bkm :global(.note){color:var(--muted);font-size:0.8125rem;margin:0.375rem 0.375rem 0}
  .bkm :global(.kdot){width:10px;height:10px;border-radius:50%;background:var(--cc);flex:none}
  .bkm :global(.kdm){display:flex;align-items:center;gap:0.5rem;min-width:0}
  .bkm :global(.tag){display:inline-flex;align-items:center;gap:0.25rem;font-size:0.75rem;font-weight:600;border-radius:99px;padding:0.125rem 0.5rem;background:var(--fill);color:var(--muted);white-space:nowrap}
  .bkm :global(.tag.wait){background:color-mix(in srgb,#c46f00 16%,var(--bg));color:#9a5600}
  :global(:root[data-theme=dark]) .bkm :global(.tag.wait){color:#ffb44d}
  .bkm :global(.tag.off){background:transparent;box-shadow:inset 0 0 0 1px var(--line)}
  .bkm :global(.sec){font-size:1rem;font-weight:700;margin:1.5rem 0.125rem 0.625rem}
  .bkm :global(.acts){display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center}
  .bkm :global(.hosts){display:flex}
  .bkm :global(.hosts .av + .av){margin-left:-6px;box-shadow:0 0 0 2px var(--bg)}
  .bkm :global(.sw){appearance:none;-webkit-appearance:none;width:46px;height:28px;border-radius:99px;background:var(--fill);position:relative;flex:none;padding:0;border:0;cursor:pointer;transition:background-color 180ms var(--ease-out)}
  .bkm :global(.sw::after){content:"";position:absolute;left:2px;top:2px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform 180ms var(--ease-out)}
  .bkm :global(.sw:checked){background:var(--accent)}
  .bkm :global(.sw:checked::after){transform:translateX(18px)}
  .bkm :global(.sw:disabled){opacity:.4;cursor:default}
  @media (prefers-reduced-motion:reduce){.bkm :global(.sw),.bkm :global(.sw::after){transition:none}}
</style>
