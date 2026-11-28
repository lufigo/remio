<script lang="ts">
  import { onMount } from "svelte";
  import Login from "./components/Login.svelte";
  import Sidebar from "./components/Sidebar.svelte";
  import TaskDetail from "./components/TaskDetail.svelte";
  import TaskList from "./components/TaskList.svelte";
  import { t } from "./lib/i18n.svelte";
  import { store } from "./lib/store.svelte";

  onMount(() => {
    void store.start();
    return () => store.stop();
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") store.selectedId = null; }} />

{#if !store.started}
  <p class="boot">{t("loading")}</p>
{:else if !store.me}
  <Login />
{:else}
  <div class="app" class:withDetail={store.selected}>
    <Sidebar />
    <TaskList />
    {#if store.selected}
      {#key store.selected.id}<TaskDetail task={store.selected} />{/key}
    {/if}
  </div>
{/if}
{#if store.toast}<div class="toast" role="status">{store.toast}</div>{/if}
