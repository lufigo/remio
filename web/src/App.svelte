<script lang="ts">
  import { onMount } from "svelte";
  import Login from "./components/Login.svelte";
  import Sidebar from "./components/Sidebar.svelte";
  import ShareDialog from "./components/ShareDialog.svelte";
  import Skeleton from "./components/Skeleton.svelte";
  import Settings from "./components/Settings.svelte";
  import TaskDetail from "./components/TaskDetail.svelte";
  import TaskList from "./components/TaskList.svelte";
  import Trash from "./components/Trash.svelte";
  import { store } from "./lib/store.svelte";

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

<svelte:window onkeydown={(e) => { if (e.key === "Escape") store.selectedId = null; }} />

{#if !store.started}
  <Skeleton />
{:else if !store.me}
  <Login />
{:else}
  <div class="app" class:withDetail={store.selected}>
    <Sidebar />
    {#if store.view.kind === "trash"}<Trash />{:else}<TaskList />{/if}
    {#if store.selected}
      {#key store.selected.id}<TaskDetail task={store.selected} />{/key}
    {/if}
  </div>
{/if}
{#if store.me && store.settingsOpen}<Settings />{/if}
{#if store.me && store.shareListId}<ShareDialog />{/if}
{#if store.toast}<div class="toast" role="status">{store.toast}</div>{/if}
