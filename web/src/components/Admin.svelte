<script lang="ts">
  import { ApiError, AuthError } from "../lib/api";
  import { PAGES, ta, type Page } from "../lib/admin";
  import { store } from "../lib/store.svelte";
  import AdminBackup from "./admin/Backup.svelte";
  import AdminDevices from "./admin/Devices.svelte";
  import AdminOverview from "./admin/Overview.svelte";
  import AdminUsers from "./admin/Users.svelte";

  let { page }: { page: Page } = $props();
  const forbidden = $derived(store.me?.role !== "admin");
</script>

<div class="layout">
  <nav class="side" aria-label={ta("title")}>
    <div class="brand">remio Admin</div>
    <div class="nav">
      {#each PAGES as p (p)}
        <a href={`#/admin/${p}`} aria-current={p === page ? "page" : undefined}>{ta(p)}</a>
      {/each}
    </div>
    <a class="back" href="#/smart/today">{ta("back")}</a>
  </nav>
  <main>
    {#if forbidden}
      <p>{ta("forbidden")}</p>
    {:else}
      {#key page}
        {#if page === "users"}<AdminUsers />{:else if page === "devices"}<AdminDevices />{:else if page === "backup"}<AdminBackup />{:else}<AdminOverview />{/if}
      {/key}
    {/if}
  </main>
</div>

<style>
  .layout{display:grid;grid-template-columns:248px minmax(0,1fr);height:100%}
  .side{background:var(--side);border-right:1px solid var(--line);padding:16px 14px;display:flex;flex-direction:column;gap:4px;overflow:auto}
  .brand{font-weight:700;font-size:17px;letter-spacing:-.02em;margin:2px 4px 14px}
  .nav{display:grid;gap:2px}
  .nav a{display:flex;padding:8px 10px;border-radius:9px;color:var(--ink);text-decoration:none}
  .nav a[aria-current=page]{background:var(--bg);box-shadow:0 0 0 1px var(--line);font-weight:600}
  .back{margin-top:auto;padding:8px 10px;color:var(--accent);text-decoration:none}
  main{padding:28px 32px;overflow:auto;display:grid;gap:18px;align-content:start}
  main :global(.grid){display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
  main :global(.card){border:1px solid var(--line);border-radius:14px;padding:18px;display:grid;gap:8px;align-content:start}
  main :global(h1){font-size:26px;letter-spacing:-.02em}
  main :global(h3){font-size:15px}
  main :global(.muted){color:var(--muted)}
  main :global(.l){color:var(--muted);font-size:13px}
  main :global(.n){font-size:26px;font-weight:700;letter-spacing:-.02em}
  main :global(.bar){height:6px;border-radius:3px;background:var(--fill);overflow:hidden}
  main :global(.bar i){display:block;height:100%;background:var(--accent)}
  main :global(.svc){display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--line)}
  main :global(.pill){padding:2px 10px;border-radius:999px;font-size:13px;font-weight:600;background:var(--fill)}
  main :global(.pill.ok){color:var(--green)}
  main :global(.pill.warn){color:var(--orange)}
  main :global(.pill.down){color:var(--red)}
  main :global(table){border-collapse:collapse;width:100%}
  main :global(th),main :global(td){text-align:left;padding:10px 8px;border-bottom:1px solid var(--line)}
  main :global(th){font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
  main :global(.actions){display:flex;gap:8px;flex-wrap:wrap}
  main :global(.msg){border:1px solid var(--red);color:var(--red);border-radius:10px;padding:8px 12px}
  main :global(pre){background:var(--fill);padding:12px;border-radius:10px;overflow:auto;margin:0}
  @media (max-width:760px){.layout{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}.side{flex-direction:row;flex-wrap:wrap;align-items:center}.back{margin:0 0 0 auto}main{padding:18px}}
</style>
