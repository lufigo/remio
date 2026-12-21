<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./components/Icon.svelte";
  import ContextMenu from "./components/ContextMenu.svelte";
  import GlobalSearch from "./components/GlobalSearch.svelte";
  import { exit } from "./lib/motion";
  import Login from "./components/Login.svelte";
  import Sidebar from "./components/Sidebar.svelte";
  import Admin from "./components/Admin.svelte";
  import ListStyle from "./components/ListStyle.svelte";
  import ShareDialog from "./components/ShareDialog.svelte";
  import Skeleton from "./components/Skeleton.svelte";
  import { t } from "./lib/i18n.svelte";
  import Settings from "./components/Settings.svelte";
  import TaskDetail from "./components/TaskDetail.svelte";
  import TaskList from "./components/TaskList.svelte";
  import NotesMove from "./components/NotesMove.svelte";
  import NotesShare from "./components/NotesShare.svelte";
  import NoteHistory from "./components/NoteHistory.svelte";
  import NoteComments from "./components/NoteComments.svelte";
  import NoteView from "./components/NoteView.svelte";
  import NotesTrash from "./components/NotesTrash.svelte";
  import NotesMentions from "./components/NotesMentions.svelte";
  import Trash from "./components/Trash.svelte";
  import CalendarView from "./components/calendar/CalendarView.svelte";
  import BookingsView from "./components/bookings/BookingsView.svelte";
  import EventDetail from "./components/calendar/EventDetail.svelte";
  import EventPopover from "./components/calendar/EventPopover.svelte";
  import CalendarShare from "./components/calendar/CalendarShare.svelte";
  import CalAdd from "./components/calendar/CalAdd.svelte";
  import ImportIcs from "./components/calendar/ImportIcs.svelte";
  import SeriesAsk from "./components/calendar/SeriesAsk.svelte";
  import { notes } from "./lib/notes.svelte";
  import { store } from "./lib/store.svelte";

  $effect(() => { if (!store.me) notes.reset(); }); // another account in the same tab must not see this tree

  // "auto" follows the system; the effect re-runs when the choice changes and the listener keeps up with system changes
  $effect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { document.documentElement.dataset.theme = store.theme === "auto" ? (mq.matches ? "dark" : "light") : store.theme; };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  });

  onMount(() => {
    void store.start();
    return () => store.stop();
  });
</script>

<svelte:window onkeydown={(e) => {
  if (e.key === "Escape" && !store.globalSearch) store.selectedId = null;
  const el = e.target as HTMLElement | null;
  if (e.key === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? "") && !el?.isContentEditable) {
    const add = document.querySelector<HTMLInputElement>("input[data-add]");
    if (add) { e.preventDefault(); add.focus(); }
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); store.globalSearch = !store.globalSearch; }
}} />

{#if !store.started}
  <Skeleton />
{:else if !store.me || store.view.kind === "auth"}
  <Login />
{:else if store.view.kind === "admin"}
  <Admin page={store.view.page} />
{:else}
  <button class="menu" aria-label={t("menu")} aria-expanded={store.navOpen} onclick={() => (store.navOpen = !store.navOpen)}><Icon name="menu" /></button>
  {#if store.navOpen}<div class="navback" out:exit role="presentation" onclick={() => (store.navOpen = false)}></div>{/if}
  <div class="app" class:withDetail={store.calPanel || store.selected || (store.shareListId && store.view.kind === "list") || ((notes.shareTarget || notes.historyId || notes.commentsId) && store.view.kind === "notes")} class:navopen={store.navOpen}>
    <Sidebar />
    {#if store.view.kind === "calendar"}<CalendarView />{:else if store.view.kind === "bookings"}<BookingsView />{:else if store.view.kind === "notes"}<NoteView />{:else if store.view.kind === "notes-trash"}<NotesTrash />{:else if store.view.kind === "notes-mentions"}<NotesMentions />{:else if store.view.kind === "trash"}<Trash />{:else}<TaskList />{/if}
    {#if store.calPanel}<EventDetail />
    {:else if store.selected}
      {#key store.selected.id}<TaskDetail task={store.selected} />{/key}
    {:else if store.shareListId && store.view.kind === "list"}<ShareDialog />
    {:else if notes.historyId && store.view.kind === "notes"}<NoteHistory />
    {:else if notes.commentsId && store.view.kind === "notes"}<NoteComments />
    {:else if notes.shareTarget && store.view.kind === "notes"}<NotesShare />{/if}
  </div>
{/if}
{#if store.me && store.syncState === "error"}
  <div class="banner" role="alert" out:exit={{ y: -8 }}>{t("offlineBanner")} <button class="btn" onclick={() => void store.sync()}>{t("retry")}</button></div>
{/if}
{#if store.me && store.inCalendar && store.calReady}
  {#if store.calSel && !store.calPanel}<EventPopover />{/if}
  {#if store.calShareId}<CalendarShare />{/if}
  {#if store.calAsk}<SeriesAsk />{/if}
  {#if store.calImport}<ImportIcs />{/if}
  {#if store.calAdd}<CalAdd />{/if}
{/if}
{#if store.me && store.settingsOpen}<Settings />{/if}
{#if store.me && (store.styleListId || notes.styleId)}<ListStyle />{/if}
{#if store.me}<ContextMenu />{/if}
{#if store.me && notes.moving}<NotesMove />{/if}
{#if store.me && store.globalSearch}<GlobalSearch />{/if}
{#if store.toast}<div class="toast" role="status" out:exit={{ y: 8 }}>{store.toast}{#if store.toastAction}{@const a = store.toastAction}<button class="undo" onclick={() => { a.run(); store.toast = null; store.toastAction = null; }}>{a.label}</button>{/if}</div>{/if}
