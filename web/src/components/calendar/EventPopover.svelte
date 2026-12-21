<script lang="ts">
  import { tick } from "svelte";
  import { t } from "../../lib/i18n.svelte";
  import { exit } from "../../lib/motion";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import EventView from "./EventView.svelte";

  /** The event next to what was clicked (design "Událost"); in the middle when it is not on screen, a sheet on a phone. */
  const W = 340;
  let el = $state<HTMLElement>();
  let pos = $state<{ left: number; top: number; side: "left" | "right" | "none" } | null>(null);
  const key = $derived(store.calSel ? `${store.calSel.id}|${store.calSel.rid ?? ""}` : "");
  const anchor = () => document.querySelector<HTMLElement>(`[data-ev="${CSS.escape(key)}"]`);
  function place() {
    if (!el) return;
    const r = anchor()?.getBoundingClientRect(), h = el.offsetHeight;
    const clamp = (y: number) => Math.max(8, Math.min(innerHeight - h - 8, y));
    if (!r) { pos = { left: (innerWidth - W) / 2, top: clamp((innerHeight - h) / 3), side: "none" }; return; }
    const right = r.right + 10 + W < innerWidth - 8, left = r.left - 10 - W > 8;
    if (right || left) pos = { left: right ? r.right + 10 : r.left - 10 - W, top: clamp(r.top - 16), side: right ? "left" : "right" };
    else pos = { left: Math.max(8, Math.min(innerWidth - W - 8, r.left)), top: clamp(r.bottom + 8), side: "none" }; // a row as wide as the view
  }
  // the height changes when the attendees arrive, so follow it
  $effect(() => {
    void key;
    if (!el) return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    void tick().then(() => { place(); el?.focus({ preventScroll: true }); });
    return () => ro.disconnect();
  });
  function close(refocus = false) { const a = anchor(); store.calSel = null; if (refocus) a?.focus(); }
  function outside(e: PointerEvent) {
    const x = e.target as HTMLElement;
    if (el?.contains(x) || x.closest("[data-ev],[role=menu],.back,.toast")) return;
    close();
  }
</script>

<svelte:window onpointerdown={outside} onresize={place} />

<div class="pop {pos?.side ?? 'none'}" class:ready={!!pos} bind:this={el} style:left={`${pos?.left ?? 0}px`} style:top={`${pos?.top ?? 0}px`}
  role="dialog" aria-label={t("calEventDetail")} tabindex="-1" out:exit={{ scale: 0.97, duration: 100 }}
  onkeydown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(true); } }}>
  <button class="x" aria-label={t("close")} onclick={() => close(true)}><Icon name="close" size={16} /></button>
  <div class="scroll"><EventView /></div>
</div>

<style>
  .pop{position:fixed;z-index:15;width:340px;max-width:calc(100vw - 16px);max-height:min(36rem,calc(100vh - 16px));display:flex;flex-direction:column;background:var(--side);border-radius:14px;
    box-shadow:0 16px 40px rgba(0,0,0,.2),0 0 0 1px var(--line);visibility:hidden}
  .pop.ready{visibility:visible;animation:pop-in 150ms var(--ease-out)}
  .pop.left{transform-origin:left 2rem}
  .pop.right{transform-origin:right 2rem}
  .pop:focus{outline:none}
  @keyframes pop-in{from{opacity:0;transform:scale(.96)}}
  @media (prefers-reduced-motion:reduce){@keyframes pop-in{from{opacity:0}}}
  .scroll{overflow:auto;padding:0.875rem;min-height:0}
  .x{position:absolute;right:0.5rem;top:0.5rem;width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:99px;color:var(--muted);z-index:1}
  @media (hover:hover) and (pointer:fine){.x:hover{background:var(--fill)}}
  @media (pointer:coarse){.x{width:2.75rem;height:2.75rem}}
  @media (max-width:760px){.pop{left:0!important;right:0;top:auto!important;bottom:0;width:100%;max-width:none;max-height:85vh;border-radius:16px 16px 0 0}}
  @media print{.pop{display:none}}
</style>
