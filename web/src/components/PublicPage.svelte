<script lang="ts">
  import { onMount } from "svelte";
  import { t } from "../lib/i18n.svelte";
  import Icon from "./Icon.svelte";

  let { token }: { token: string } = $props();
  type Item = { id: string; parent_id: string | null; kind: "folder" | "note"; title: string; icon: string | null; position: string };
  type Note = { id: string; title: string; icon: string | null; doc: object; files: { id: string; name: string }[] };
  type Top = { kind: "note" } & Note | { kind: "folder"; id: string; title: string; icon: string | null; nodes: Item[] };

  const base = $derived(`/api/v1/public/notes/${token}`);
  let phase = $state<"loading" | "gone" | "password" | "error" | "ready">("loading");
  let top = $state<Top | null>(null);
  let picked = $state<string | null>(null);
  let note = $state<Note | null>(null);
  let pw = $state(""), wrong = $state(false), busy = $state(false);
  let stamp = $state(""); // the serialized document: the editor is rebuilt only when it changed

  const get = (p = "") => fetch(`${base}${p}`, { credentials: "same-origin", cache: "no-store" });
  async function load(quiet = false) {
    try {
      const r = await get();
      if (r.status === 404) { phase = "gone"; return; }
      if (r.status === 401) { phase = "password"; return; }
      if (!r.ok) { if (!quiet) phase = "error"; return; }
      top = await r.json();
      phase = "ready";
      if (top!.kind === "note") show(top as Note);
      else {
        const first = picked && (top as { nodes: Item[] }).nodes.some((n) => n.id === picked) ? picked : firstNote((top as { nodes: Item[] }).nodes);
        picked = first;
        if (first) await open(first); else note = null;
      }
    } catch { if (!quiet) phase = "error"; }
  }
  function show(n: Note) { const s = JSON.stringify([n.title, n.doc]); if (s !== stamp) { stamp = s; note = n; } }
  async function open(id: string) {
    picked = id;
    const r = await get(`/nodes/${id}`);
    if (r.ok) show(await r.json());
    else if (r.status === 404) void load(true);
  }
  // notes in tree order: children sorted by position, depth first
  function firstNote(nodes: Item[]): string | null {
    const kids = (p: string | null) => nodes.filter((n) => n.parent_id === p).sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    const walk = (p: string | null): string | null => { for (const n of kids(p)) { if (n.kind === "note") return n.id; const f = walk(n.id); if (f) return f; } return null; };
    return walk((top as { id: string }).id);
  }
  async function unlock(e: Event) {
    e.preventDefault();
    busy = true; wrong = false;
    try {
      const r = await fetch(`${base}/unlock`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
      if (r.status === 403 || r.status === 429) wrong = true;
      else if (r.status === 404) phase = "gone";
      else if (r.ok) { pw = ""; await load(); }
    } finally { busy = false; }
  }

  $effect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { document.documentElement.dataset.theme = mq.matches ? "dark" : "light"; };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  });
  onMount(() => {
    void load();
    const h = setInterval(() => { if (phase === "ready" && !document.hidden) void load(true); }, 30_000);
    return () => clearInterval(h);
  });

  const tree = $derived(top?.kind === "folder" ? top.nodes : []);
  const rows = $derived.by(() => {
    const out: { n: Item; depth: number }[] = [];
    const kids = (p: string | null) => tree.filter((n) => n.parent_id === p).sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    const walk = (p: string | null, depth: number) => { for (const n of kids(p)) { out.push({ n, depth }); if (n.kind === "folder") walk(n.id, depth + 1); } };
    if (top?.kind === "folder") walk(top.id, 0);
    return out;
  });
  $effect(() => { document.title = note?.title || (top && top.title) || "remio"; });
</script>

<main class="pub" class:wide={top?.kind === "folder" && phase === "ready"}>
  {#if phase === "loading"}
    <p class="msg" role="status">{t("pubLoading")}</p>
  {:else if phase === "gone"}
    <div class="msg"><Icon name="lock" size={28} /><h1>{t("pubGone")}</h1><p>{t("pubGoneHint")}</p></div>
  {:else if phase === "error"}
    <div class="msg"><h1>{t("errOffline")}</h1><button class="btn" onclick={() => { phase = "loading"; void load(); }}>{t("retry")}</button></div>
  {:else if phase === "password"}
    <form class="msg pw" onsubmit={unlock}>
      <Icon name="lock" size={28} /><h1>{t("pubPassword")}</h1>
      <input type="password" bind:value={pw} autocomplete="off" aria-label={t("pubPasswordField")} placeholder={t("pubPasswordField")} maxlength="200" required />
      {#if wrong}<p class="bad" role="alert">{t("pubWrong")}</p>{/if}
      <button class="btn primary" disabled={busy || !pw}>{t("pubOpen")}</button>
    </form>
  {:else if top}
    {#if top.kind === "folder"}
      <nav class="side" aria-label={top.title}>
        <h2>{top.title || t("untitled")}</h2>
        <ul>
          {#each rows as { n, depth } (n.id)}
            <li>{#if n.kind === "folder"}<span class="f" style:padding-left={`${0.5 + depth}rem`}><Icon name="folder" size={16} />{n.title || t("untitled")}</span>
              {:else}<button class:cur={n.id === picked} style:padding-left={`${0.5 + depth}rem`} onclick={() => void open(n.id)}><Icon name="file" size={16} />{n.title || t("untitled")}</button>{/if}</li>
          {/each}
        </ul>
      </nav>
    {/if}
    <article>
      {#if note}
        <h1>{note.title || t("untitled")}</h1>
        {#key stamp}{#await import("./notes/Editor.svelte") then { default: Editor }}<Editor doc={note.doc} files={`${base}/files/`} editable={false} />{/await}{/key}
      {:else}<p class="msg">{t("pubEmpty")}</p>{/if}
      <footer>{t("pubFooter")}</footer>
    </article>
  {/if}
</main>

<style>
  .pub { min-height: 100%; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; align-content: start; padding: 2rem 1.25rem 3rem; }
  .pub.wide { grid-template-columns: 16rem minmax(0, 1fr); justify-items: stretch; gap: 2rem; padding: 0; }
  article { width: min(46rem, 100%); margin: 0 auto; padding: 2rem 1.25rem 3rem; }
  .wide article { margin: 0; padding: 2rem 2rem 3rem 0; }
  h1 { font-size: 2rem; letter-spacing: -0.02em; margin-bottom: 1rem; }
  .side { background: var(--side); border-right: 1px solid var(--line); padding: 1.5rem 0.75rem; min-height: 100vh; }
  .side h2 { font-size: 1rem; margin: 0 0.5rem 0.75rem; }
  ul { list-style: none; margin: 0; padding: 0; }
  li > button, .f { display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.375rem 0.5rem; border-radius: 8px; font-size: 0.875rem; }
  .f { color: var(--muted); }
  li > button:hover { background: var(--fill); }
  li > button.cur { background: var(--fill); font-weight: 600; }
  .msg { text-align: center; color: var(--muted); display: flex; flex-direction: column; align-items: center; gap: 0.75rem; margin-top: 18vh; }
  .msg h1 { font-size: 1.25rem; color: var(--ink); margin: 0; }
  .pw { max-width: 20rem; width: 100%; }
  .pw input { width: 100%; }
  .bad { color: var(--red); font-size: 0.875rem; }
  footer { margin-top: 3rem; font-size: 0.75rem; color: var(--muted); }
  @media (max-width: 760px) { .pub.wide { grid-template-columns: minmax(0, 1fr); gap: 0; } .side { min-height: 0; border-right: 0; border-bottom: 1px solid var(--line); } .wide article { padding: 1.25rem; } }
</style>
