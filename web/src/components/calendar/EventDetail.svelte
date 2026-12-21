<script lang="ts">
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";
  import EventEdit from "./EventEdit.svelte";
  import EventView from "./EventView.svelte";

  /** The right pane of an event: the editor, or the event to read beside the day view. */
</script>

<aside class="detail" aria-label={store.calEditing ? t("calEditEvent") : t("calEventDetail")}>
  {#key `${store.calSel?.id}|${store.calSel?.rid ?? ""}`}
    {#if store.calEditing}
      <EventEdit />
    {:else}
      <button class="x" aria-label={t("close")} onclick={() => (store.calSel = null)}><Icon name="close" size={16} /></button>
      <EventView />
    {/if}
  {/key}
</aside>

<style>
  .detail{position:relative;border-left:1px solid var(--line);background:var(--side);padding:1rem 1rem 1.75rem;overflow:auto;min-height:0}
  .x{position:absolute;right:0.75rem;top:0.875rem;width:1.75rem;height:1.75rem;display:grid;place-items:center;border-radius:99px;color:var(--muted)}
  @media (hover:hover) and (pointer:fine){.x:hover{background:var(--fill)}}
  @media (pointer:coarse){.x{width:2.75rem;height:2.75rem}}
  @media (max-width:760px){.detail{position:fixed;inset:0;z-index:5}}
  @media print{.detail{display:none}}
</style>
