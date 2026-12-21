<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { COLORS, SMART, SMART_COLOR as TILE } from "../lib/model";
  import { tick } from "svelte";
  import { collapse, exit } from "../lib/motion";
  import { listMenu } from "../lib/menus";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";
  import ListIcon from "./ListIcon.svelte";
  import NotesTree from "./NotesTree.svelte";
  import CalendarSide from "./calendar/CalendarSide.svelte";

  const TILE_ICON = { today: "cal", scheduled: "calsched", all: "tray", urgent: "alarm", done: "check" } as const;
  let adding = $state(false);
  // the account menu above the name: settings and sign-out (artifact board WebUzivatelMenu)
  let userOpen = $state(false);
  let userEl = $state<HTMLElement>();
  async function toggleUser() {
    userOpen = !userOpen;
    if (userOpen) { await tick(); userEl?.querySelector<HTMLElement>("[role=menuitem]")?.focus(); }
  }
  function userKeys(e: KeyboardEvent) {
    if (!userOpen) return;
    if (e.key === "Escape") { userOpen = false; userEl?.querySelector<HTMLElement>(".ubtn")?.focus(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(userEl?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    e.preventDefault();
  }
  let name = $state("");
  let color = $state(COLORS[0]!);

  function create(e: SubmitEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    store.createList(n, color);
    name = ""; adding = false;
  }
  // module switcher: a popover with a badge, a name and a line of what the module is, the current one ticked (WebPrepinac in the design)
  let switching = $state(false);
  let swEl: HTMLElement | undefined = $state();
  const MODULES = [
    { id: "tasks", name: () => t("modTasks"), sub: () => t("modTasksSub"), icon: "check", color: "#0071e3" },
    { id: "notes", name: () => t("modNotes"), sub: () => t("modNotesSub"), icon: "notes", color: "#0f8b8d" },
    { id: "calendar", name: () => t("modCalendar"), sub: () => t("modCalendarSub"), icon: "cal", color: "#e5243b" },
  ] as const;
  const here = $derived(store.module);
  const cur = $derived(MODULES.find((m) => m.id === here)!);
  function openSwitch() {
    switching = !switching;
    if (switching) void tick().then(() => swEl?.querySelector<HTMLElement>(".swi.cur")?.focus());
  }
  function swKey(e: KeyboardEvent) {
    const items = [...(swEl?.querySelectorAll<HTMLButtonElement>(".swi") ?? [])], i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") { switching = false; e.stopPropagation(); (document.querySelector(".brand") as HTMLElement | null)?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Tab") switching = false;
  }
  const sync = $derived(store.syncState === "syncing" ? t("syncing") : store.syncState === "error" ? t("syncErr") : t("syncOk"));
  const initial = $derived((store.me?.display_name ?? "?").trim().charAt(0).toUpperCase());
</script>

<svelte:window onkeydown={userKeys} onpointerdown={(e) => {
  if (switching && !swEl?.contains(e.target as Node) && !(e.target as HTMLElement).closest(".brand")) switching = false;
  if (userOpen && !userEl?.contains(e.target as Node)) userOpen = false;
}} onhashchange={() => { switching = false; userOpen = false; }} />

<nav class="side" aria-label={t("sidebar")}>
  <div class="swrap">
    <button class="brand" class:open={switching} aria-haspopup="menu" aria-expanded={switching} aria-label={t("switchModule")} onclick={openSwitch}>
      <span class="logo" style:background={cur.color}><Icon name={cur.icon} size={14} /></span>remio<span class="mod">· {cur.name()}</span><span class="bchev" class:open={switching}><Icon name="chevdown" size={14} /></span>
    </button>
    {#if switching}
      <div class="swmenu" role="menu" tabindex="-1" bind:this={swEl} out:exit={{ scale: 0.97, duration: 90 }} onkeydown={swKey}>
        {#each MODULES as m (m.id)}
          <button class="swi" class:cur={here === m.id} role="menuitem" onclick={() => { switching = false; store.switchModule(m.id); }}>
            <span class="bd" style:background={m.color}><Icon name={m.icon} size={18} /></span>
            <span class="tx"><b>{m.name()}</b><small>{m.sub()}</small></span>
            {#if here === m.id}<span class="ok"><Icon name="done" size={18} /></span>{/if}
          </button>
        {/each}
      </div>
    {/if}
  </div>
  {#if store.inCalendar}<CalendarSide />{:else if store.inNotes}<NotesTree />{:else}
  <div class="tiles">
    {#each SMART as k (k)}
      <button class="tile" class:span={k === "done"} class:cur={store.view.kind === "smart" && store.view.smart === k} style:--c={TILE[k]}
        onclick={() => store.go({ kind: "smart", smart: k })}>
        <span class="top"><Icon name={TILE_ICON[k]} /><span class="n">{store.counts[k]}</span></span><span class="t">{t(`smart_${k}` as never)}</span>
      </button>
    {/each}
  </div>

  <h2>{t("myLists")}</h2>
  <ul>
    {#each store.lists as l (l.id)}
      <li out:collapse|local>
        <button class="si" class:cur={store.view.kind === "list" && store.view.id === l.id} oncontextmenu={(e) => store.openMenu(e, listMenu(l))} onclick={() => store.go({ kind: "list", id: l.id })}>
          <i class="badge" style:background={l.color ?? "#8e8e93"}><ListIcon name={l.icon} size={16} /></i>
          <span class="name">{l.name}</span>
          <span class="c">{#if store.sharedLists.has(l.id)}<span role="img" aria-label={t("sharedWith")}><Icon name="group" size={16} /></span>{/if}{store.listCounts[l.id] ?? ""}</span>
        </button>
      </li>
    {/each}
  </ul>

  <button class="si trash" class:cur={store.view.kind === "trash"} onclick={() => store.go({ kind: "trash" })}>
    <Icon name="trash" size={18} /><span class="name">{t("trash")}</span><span class="c">{store.trash.length || ""}</span>
  </button>

  {#if adding}
    <form onsubmit={create}>
      <input bind:value={name} placeholder={t("listName")} aria-label={t("listName")} maxlength="200" />
      <div class="sw">
        {#each COLORS as c (c)}
          <button type="button" class="swatch" class:sel={color === c} style:--c={c} aria-label={c} aria-pressed={color === c} onclick={() => (color = c)}></button>
        {/each}
      </div>
      <div class="acts"><button class="btn primary" type="submit">{t("create")}</button><button class="btn" type="button" onclick={() => (adding = false)}>{t("cancel")}</button></div>
    </form>
  {:else}
    <button class="add" onclick={() => (adding = true)}>+ {t("newList")}</button>
  {/if}

  {#if store.tagGroups.length}
    <h2>{t("tags")}</h2>
    <div class="chips">
      <button class="chip" class:cur={store.view.kind === "smart" && store.view.smart === "all"} onclick={() => store.go({ kind: "smart", smart: "all" })}>{t("allTags")}</button>
      {#each store.tagGroups as g (g.key)}
        <button class="chip" class:cur={store.view.kind === "tag" && store.view.key === g.key} style:--tc={g.color ?? undefined}
          onclick={() => store.go({ kind: "tag", key: g.key })}>#{g.name}{#if g.count}<span>{g.count}</span>{/if}</button>
      {/each}
    </div>
  {/if}

  {/if}

  <div class="sync" class:err={store.syncState === "error"} class:tight={store.inNotes}><i class="led"></i>{sync}<button title={t("syncNow")} onclick={() => void store.sync()}>{t("syncShort")}</button></div>
  <div class="user" bind:this={userEl}>
    {#if userOpen}
      <div class="umenu" role="menu" aria-label={t("account")} out:exit={{ y: 4 }}>
        <div class="hd"><b>{store.me?.display_name}</b>{#if store.me?.email}<span>{store.me.email}</span>{/if}</div>
        <button role="menuitem" onclick={() => { userOpen = false; store.settingsOpen = true; }}><Icon name="settings" size={18} />{t("settings")}</button>
        <button role="menuitem" onclick={() => { userOpen = false; void store.logout(); }}><Icon name="leave" size={18} />{t("logout")}</button>
      </div>
    {/if}
    <button class="ubtn" class:on={userOpen} aria-haspopup="menu" aria-expanded={userOpen} onclick={toggleUser}>
      <span class="av" style:--c="var(--accent)">{initial}</span><span class="me">{store.me?.display_name}</span><span class="chv"><Icon name="select" size={16} /></span>
    </button>
    {#if store.me?.role === "admin"}<a class="btn sm adm" href="#/admin/overview">{t("admin")}</a>{/if}
  </div>
</nav>

<style>
  .side{background:var(--side);border-right:1px solid var(--line);padding:1rem 0.875rem;display:flex;flex-direction:column;overflow:auto;min-height:0}
  .brand{display:flex;align-items:center;gap:0.5rem;font-weight:700;font-size:1.0625rem;letter-spacing:-.02em;margin:2px 0.25rem 0.875rem}
  .brand .logo :global(.i){stroke-width:2.6}
  .brand{width:fit-content;padding:0.125rem 0.25rem;border-radius:9px;transition:background-color 140ms ease}
  .swrap{position:relative;margin:2px 0 0.875rem}
  .swrap .brand{margin:0}
  .brand.open{background:color-mix(in srgb,var(--ink) 8%,transparent)}
  .mod{font-weight:500;font-size:0.8125rem;color:var(--muted);letter-spacing:0;margin-left:-0.125rem}
  .swmenu{position:absolute;top:calc(100% + 0.25rem);left:0;width:16rem;z-index:20;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(20px) saturate(180%);border-radius:14px;padding:0.375rem;box-shadow:0 12px 32px rgba(0,0,0,.16),0 0 0 1px rgba(0,0,0,.06);transform-origin:top left;
    transition:opacity 125ms var(--ease-out),transform 125ms var(--ease-out)}
  @starting-style{.swmenu{opacity:0;transform:scale(.96)}}
  .swmenu:focus{outline:none}
  .swi{display:flex;align-items:center;gap:0.75rem;width:100%;padding:0.5625rem 0.625rem;border-radius:10px;text-align:left}
  .swi.cur{background:var(--fill)}
  .swi:focus-visible{background:var(--fill);outline:none}
  @media (hover:hover) and (pointer:fine){.swi:hover{background:var(--fill)}}
  .bd{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;flex:none}
  .bd :global(.i){stroke:#fff}
  .tx{display:grid;min-width:0}
  .tx b{font-size:0.875rem;font-weight:600}
  .tx small{font-size:0.75rem;color:var(--muted)}
  .ok{margin-left:auto;color:var(--accent);display:grid}
  .bchev{color:var(--muted);display:grid;transition:transform 160ms var(--ease-out)}
  .bchev.open{transform:rotate(180deg)}
  @media (prefers-reduced-motion:reduce){.bchev{transition:none}}
  @media (hover:hover) and (pointer:fine){.brand:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}}
  .tiles{display:grid;grid-template-columns:1fr 1fr;gap:0.5rem}
  .tile{border-radius:12px;padding:0.625rem 0.75rem;color:#fff;background:var(--c);display:flex;flex-direction:column;gap:0.875rem;min-height:74px}
  .tile.span{grid-column:span 2;min-height:0;flex-direction:row;align-items:center;justify-content:space-between;gap:0.625rem}
  .tile.span .top{order:2;gap:0.625rem;flex-direction:row-reverse}
  .tile.span .top .n{font-size:1.25rem}
  .tile{transition:box-shadow 160ms var(--ease-out),transform 120ms var(--ease-out)}
  .tile:active{transform:scale(.97)}
  .tile.cur{box-shadow:0 0 0 2px var(--side),0 0 0 4px var(--c)}
  .top{display:flex;justify-content:space-between;align-items:center}
  .n{font-size:1.5rem;font-weight:700;letter-spacing:-.02em}
  .t{font-size:0.8125rem;font-weight:600}
  h2{font-size:0.75rem;font-weight:600;color:var(--muted);margin:1.25rem 0.375rem 0.375rem}
  ul{list-style:none;margin:0;padding:0;display:grid;gap:2px}
  li{transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out)}
  @starting-style{li{opacity:0;transform:translateY(-4px)}}
  .si{display:flex;align-items:center;gap:0.625rem;width:100%;padding:0.4375rem 0.5rem;border-radius:9px;font-size:0.875rem;font-weight:500;transition:background-color 140ms ease,transform 140ms var(--ease-out)}
  .si:active{transform:scale(.98)}
  .si.cur{background:color-mix(in srgb,var(--ink) 8%,transparent)}
  @media (hover:hover) and (pointer:fine){.si:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}}
  .trash{margin-top:0.25rem;color:var(--muted)}
  .badge{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;color:#fff;flex:none;font-style:normal}
  .badge :global(svg){stroke:#fff}
  .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
  .c{margin-left:auto;color:var(--muted);font-size:0.8125rem;font-variant-numeric:tabular-nums;display:flex;gap:0.375rem;align-items:center}
  .add{padding:0.4375rem 0.5rem;color:var(--accent);font-weight:600;font-size:0.875rem}
  form{display:grid;gap:0.5rem;padding:0.5rem;background:var(--bg);border-radius:12px;border:1px solid var(--line);margin-top:0.25rem}
  .sw{display:flex;gap:0.375rem;flex-wrap:wrap}
  .swatch{width:22px;height:22px;border-radius:50%;background:var(--c)}
  .swatch.sel{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--c)}
  .acts{display:flex;gap:0.375rem}
  .chips{display:flex;flex-wrap:wrap;gap:0.375rem;padding:0 0.25rem}
  .chip{background:color-mix(in srgb,var(--tc,var(--muted)) 16%,var(--bg));color:var(--tc,var(--ink));font-size:0.8125rem;font-weight:600;padding:0.3125rem 0.6875rem;border-radius:99px;display:inline-flex;gap:0.375rem}
  .chip.cur{background:var(--tc,var(--accent));color:#fff}
  .chip span{opacity:.7}
  .sync.tight{margin-top:0} /* notes: the tree's own footer takes the free space, so the two sit together at the bottom */
  .sync{display:flex;align-items:center;gap:0.5rem;margin-top:auto;padding:1.125rem 0.375rem 0;font-size:0.75rem;color:var(--muted)}
  .led{width:7px;height:7px;border-radius:50%;background:var(--green);transition:background-color 200ms var(--ease-out)}
  .sync.err .led{background:var(--red)}
  .sync button{margin-left:auto;white-space:nowrap;color:var(--accent);font-weight:600;font-size:0.75rem;padding:0.1875rem 0.375rem;border-radius:6px}
  .user{position:relative;display:flex;flex-wrap:wrap;row-gap:0.625rem;margin:0.875rem 0 0;padding-top:0.625rem;border-top:1px solid var(--line);font-size:0.8125rem}
  .ubtn{flex:1 1 100%;display:flex;align-items:center;gap:0.5625rem;min-width:0;padding:0.375rem 0.4375rem;border-radius:10px;color:var(--ink);font:inherit;text-align:left;transition:background-color 140ms ease}
  .ubtn.on{background:var(--fill)}
  @media (hover:hover) and (pointer:fine){.ubtn:hover{background:var(--fill)}}
  .ubtn .av,.ubtn .me{height:28px;line-height:28px}
  .me{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
  .chv{display:flex;align-items:center;height:28px;color:var(--muted)}
  .adm{flex:1 1 100%;justify-content:center;text-decoration:none;color:var(--ink)}
  .umenu{position:absolute;left:0;bottom:calc(100% + 6px);width:14.5rem;background:var(--bg);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.16),0 0 0 1px var(--line);padding:0.375rem;z-index:30;display:flex;flex-direction:column;transform-origin:bottom left;transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out)}
  @starting-style{.umenu{opacity:0;transform:translateY(4px) scale(.98)}}
  .umenu .hd{display:grid;gap:2px;padding:0.5rem 0.625rem 0.625rem;border-bottom:1px solid var(--line);margin-bottom:0.25rem}
  .umenu .hd b{font-weight:600;overflow:hidden;text-overflow:ellipsis}
  .umenu .hd span{color:var(--muted);font-size:0.75rem;overflow:hidden;text-overflow:ellipsis}
  .umenu button{display:flex;align-items:center;gap:0.625rem;height:36px;padding:0 0.625rem;border-radius:8px;font-size:0.875rem;color:var(--ink);text-align:left}
  .umenu button :global(.i){color:var(--muted)}
  .umenu button:focus-visible{background:var(--fill);outline:none}
  @media (hover:hover) and (pointer:fine){.umenu button:hover{background:var(--fill)}}
  @media (prefers-reduced-motion:reduce){@starting-style{.umenu{transform:none}}}
  @media (max-width:760px){
    .side{position:fixed;inset:0 18% 0 0;z-index:8;max-height:none;transform:translateX(-102%);transition:transform 220ms var(--ease-out);box-shadow:4px 0 24px rgba(0,0,0,.25)}
    :global(.app.navopen) .side{transform:none}
  }
  @media (max-width:760px) and (prefers-reduced-motion:reduce){.side{transition:none}}
  @media (prefers-reduced-motion:reduce){.si:active,.tile:active{transform:none}@starting-style{li{transform:none}}}
</style>
