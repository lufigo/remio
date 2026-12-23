<script lang="ts">
  import { ApiError, AuthError } from "../lib/api";
  import { PAGES, ta, type Page } from "../lib/admin";
  import { t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";
  import AdminBackup from "./admin/Backup.svelte";
  import AdminDevices from "./admin/Devices.svelte";
  import AdminLinks from "./admin/Links.svelte";
  import AdminOverview from "./admin/Overview.svelte";
  import AdminUsers from "./admin/Users.svelte";
  import AdminAuth from "./admin/Auth.svelte";
  import AdminCalendar from "./admin/Calendar.svelte";

  let { page }: { page: Page } = $props();
  const forbidden = $derived(store.me?.role !== "admin");
  const ICON = { overview: "grid", users: "group", auth: "key", calendar: "cal", devices: "phone", links: "link", backup: "db" } as const;
</script>

<div class="layout">
  <nav class="side" aria-label={ta("title")}>
    <div class="brand"><span class="logo"><Icon name="check" size={14} /></span>remio <span class="pillt">{t("adminBadge")}</span></div>
    <div class="nav">
      {#each PAGES as p (p)}
        <a href={`#/admin/${p}`} aria-current={p === page ? "page" : undefined}><Icon name={ICON[p]} />{ta(p)}</a>
      {/each}
    </div>
    <a class="btn back" href="#/smart/today"><Icon name="back" size={16} />{ta("back")}</a>
  </nav>
  <main>
    {#if forbidden}
      <p>{ta("forbidden")}</p>
    {:else}
      {#key page}
        {#if page === "users"}<AdminUsers />{:else if page === "auth"}<AdminAuth />{:else if page === "calendar"}<AdminCalendar />{:else if page === "devices"}<AdminDevices />{:else if page === "links"}<AdminLinks />{:else if page === "backup"}<AdminBackup />{:else}<AdminOverview />{/if}
      {/key}
    {/if}
  </main>
</div>

<style>
  .layout{display:grid;grid-template-columns:15.5rem minmax(0,1fr);height:100%}
  .side{background:var(--side);border-right:1px solid var(--line);padding:1rem 0.875rem;display:flex;flex-direction:column;gap:2px;overflow:auto}
  .brand{display:flex;align-items:center;gap:0.5rem;font-weight:700;font-size:1.0625rem;letter-spacing:-.02em;margin:2px 0.25rem 0.875rem}
  .brand .logo :global(.i){stroke-width:2.6}
  .pillt{margin-left:0.25rem;font-size:0.75rem;font-weight:600;padding:0.1875rem 0.625rem;border-radius:99px;background:color-mix(in srgb,var(--accent) 16%,var(--bg));color:var(--accent);letter-spacing:0}
  .nav{display:grid;gap:2px}
  .nav a{display:flex;align-items:center;gap:0.625rem;padding:0.4375rem 0.5rem;border-radius:9px;color:var(--ink);text-decoration:none;font-size:0.875rem;font-weight:500;transition:background-color 140ms ease,transform 140ms var(--ease-out)}
  .nav a:active{transform:scale(.98)}
  .nav a[aria-current=page]{background:color-mix(in srgb,var(--ink) 8%,transparent)}
  @media (hover:hover) and (pointer:fine){.nav a:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}}
  .back{margin-top:auto;display:flex;align-items:center;gap:0.5rem;justify-content:center;text-decoration:none;color:var(--ink)}
  main{padding:2rem 2.5rem;overflow:auto;display:grid;gap:0.75rem;align-content:start}
  main :global(h1){font-size:1.75rem;font-weight:800;letter-spacing:-.025em}
  main :global(.muted){color:var(--muted);font-size:0.875rem;max-width:40rem;margin-top:-0.375rem}
  main :global(.grid2){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(22.5rem,100%),1fr));gap:0.75rem}
  main :global(.grid){display:grid;grid-template-columns:repeat(auto-fit,minmax(12.5rem,1fr));gap:0.75rem;margin:0.75rem 0}
  main :global(.card){border:1px solid var(--line);border-radius:14px;background:var(--bg);padding:1rem 1.125rem;display:grid;gap:2px;align-content:start}
  main :global(h3){font-size:0.9375rem;font-weight:700;margin-bottom:0.625rem}
  main :global(.l){color:var(--muted);font-size:0.75rem;font-weight:600}
  main :global(.card .muted){margin-top:0;font-size:0.875rem;margin-bottom:0.625rem}
  main :global(.n){font-size:1.75rem;font-weight:800;letter-spacing:-.02em;margin-top:2px}
  main :global(.card > .l:last-child){font-weight:400;font-size:0.8125rem}
  main :global(.bar){height:8px;border-radius:99px;background:var(--fill);overflow:hidden;margin-top:0.625rem}
  main :global(.bar i){display:block;height:100%;background:var(--accent);border-radius:99px}
  main :global(.svc){display:flex;justify-content:space-between;gap:1rem;padding:0.5rem 0;font-size:0.875rem;border-top:1px solid var(--line)}
  main :global(.svc:first-of-type){border-top:0}
  main :global(.svc > span:first-child){color:var(--muted)}
  main :global(.pill){display:inline-flex;align-items:center;gap:0.375rem;font-size:0.875rem;font-weight:400;background:none;padding:0}
  main :global(.pill::before){content:"";width:8px;height:8px;border-radius:50%;background:var(--green)}
  main :global(.pill.warn::before){background:var(--orange)}
  main :global(.pill.down::before){background:var(--red)}
  main :global(table){border-collapse:separate;border-spacing:0;width:100%;font-size:0.875rem;border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-top:0.5rem}
  main :global(th){background:var(--side);font-size:0.75rem;font-weight:600;color:var(--muted);text-align:left;padding:0.625rem 1rem;border-bottom:1px solid var(--line)}
  main :global(td){text-align:left;padding:0.75rem 1rem;border-bottom:1px solid var(--line);vertical-align:middle}
  main :global(tr:last-child td){border-bottom:0}
  main :global(.who){display:flex;align-items:center;gap:0.625rem}
  main :global(.tag){display:inline-flex;font-size:0.75rem;font-weight:600;padding:0.1875rem 0.625rem;border-radius:99px;background:var(--fill)}
  main :global(.tag.acc){background:color-mix(in srgb,var(--accent) 16%,var(--bg));color:var(--accent)}
  main :global(.tag.ok){background:color-mix(in srgb,var(--green) 18%,var(--bg));color:var(--green)}
  main :global(.tag.bad){background:color-mix(in srgb,var(--red) 16%,var(--bg));color:var(--red)}
  main :global(.actions){display:flex;gap:0.5rem;flex-wrap:wrap}
  main :global(td .actions){justify-content:flex-end}
  main :global(td .btn){padding:0.25rem 0.75rem;font-size:0.8125rem}
  main :global(.head){display:flex;justify-content:space-between;align-items:flex-start;gap:1rem}
  main :global(.soon){opacity:.5;display:inline-flex;align-items:center;gap:0.5rem;pointer-events:none}
  main :global(.note){font-size:0.75rem;color:var(--muted);margin:0.25rem 0.25rem 0}
  main :global(.msg){border:1px solid var(--red);color:var(--red);border-radius:10px;padding:0.5rem 0.75rem}
  main :global(pre){background:#1c1c1e;color:#e5e5ea;padding:0.875rem 1rem;border-radius:12px;overflow:auto;margin:0.625rem 0 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.8125rem;line-height:1.6}
  @media (prefers-reduced-motion:reduce){.nav a:active{transform:none}}
  @media (max-width:760px){.layout{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}.side{flex-direction:row;flex-wrap:wrap;align-items:center}.back{margin:0 0 0 auto}main{padding:1.125rem}}
</style>
