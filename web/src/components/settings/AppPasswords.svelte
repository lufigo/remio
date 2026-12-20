<script lang="ts">
  // App passwords for calendar apps (CalDAV server, D-105): shown once, then only the name and last use remain
  import { api, ApiError } from "../../lib/api";
  import { t } from "../../lib/i18n.svelte";
  import { store } from "../../lib/store.svelte";
  import Icon from "../Icon.svelte";

  type Item = { id: string; name: string; created_at: string; last_used_at: string | null };
  type State = { enabled: boolean; username: string; server_url: string; items: Item[] };
  let s = $state<State | null>(null);
  let name = $state(""), err = $state(""), busy = $state(false);
  let fresh = $state<{ name: string; password: string } | null>(null);

  async function load() {
    try { s = await api<State>("/me/app-passwords"); } catch { err = t("au_err_generic"); }
  }
  void load();

  async function create(e: SubmitEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    busy = true;
    err = "";
    try {
      const r = await api<{ name: string; password: string }>("/me/app-passwords", { method: "POST", body: { name: name.trim() } });
      fresh = { name: r.name, password: r.password };
      name = "";
      await load();
    } catch (x) {
      const code = x instanceof ApiError ? x.code : "";
      err = code === "limit_reached" ? t("ap_limit") : code === "caldav_disabled" ? t("ap_off") : t("au_err_generic");
    }
    busy = false;
  }

  // a one-time link to an Apple profile (D-106): the browser downloads it, the device then installs it
  async function profile() {
    if (busy || !name.trim()) return;
    busy = true;
    err = "";
    try {
      const r = await api<{ url: string }>("/me/app-passwords/profile", { method: "POST", body: { name: name.trim() } });
      const u = new URL(r.url);
      if (u.origin !== location.origin && u.protocol !== "https:") throw new Error("insecure");
      location.assign(r.url);
      name = "";
      store.flash(t("ap_profileDone"));
      setTimeout(() => void load(), 3000);
    } catch (x) {
      const code = x instanceof ApiError ? x.code : "";
      err = code === "limit_reached" ? t("ap_limit") : code === "caldav_disabled" ? t("ap_off") : t("au_err_generic");
    }
    busy = false;
  }

  async function revoke(it: Item) {
    try {
      await api(`/me/app-passwords/${it.id}`, { method: "DELETE" });
      if (s) s.items = s.items.filter((x) => x.id !== it.id);
      store.flash(t("ap_revoked", it.name));
    } catch { err = t("au_err_generic"); }
  }

  const copy = (v: string) => navigator.clipboard?.writeText(v).then(() => store.flash(t("ap_copied")), () => {});
  const when = (v: string | null) => (v ? new Date(v).toLocaleDateString(store.me?.prefs.locale ?? "cs", { day: "numeric", month: "short", year: "numeric" }) : t("ap_never"));
</script>

<p class="hint">{t("ap_hint")}</p>
{#if err}<p class="msg" role="alert">{err}</p>{/if}
{#if s}
  {#if !s.enabled}
    <p class="msg">{t("ap_off")}</p>
  {:else}
    <div class="grp">{t("ap_connect")}
      <div class="kv"><span>{t("ap_server")}</span><code>{s.server_url}</code><button class="btn ghost" aria-label={t("copy")} onclick={() => copy(s!.server_url)}><Icon name="copy" size={16} /></button></div>
      <div class="kv"><span>{t("ap_user")}</span><code>{s.username}</code><button class="btn ghost" aria-label={t("copy")} onclick={() => copy(s!.username)}><Icon name="copy" size={16} /></button></div>
    </div>

    {#if fresh}
      <div class="fresh" role="status">
        <b>{t("ap_freshTitle", fresh.name)}</b>
        <div class="kv"><code class="pw">{fresh.password}</code><button class="btn" onclick={() => copy(fresh!.password)}><Icon name="copy" size={16} /> {t("copy")}</button></div>
        <small>{t("ap_freshHint")}</small>
        <button class="btn primary done" onclick={() => (fresh = null)}>{t("ap_done")}</button>
      </div>
    {/if}

    <form class="add" onsubmit={create}>
      <label>{t("ap_name")}<input bind:value={name} maxlength="100" placeholder={t("ap_namePh")} required /></label>
      <button class="btn primary" disabled={busy || !name.trim()}><Icon name="key" size={16} /> {t("ap_create")}</button>
      <button type="button" class="btn" disabled={busy || !name.trim()} onclick={() => void profile()}><Icon name="download" size={16} /> {t("ap_profile")}</button>
    </form>
    <small>{t("ap_profileHint")}</small>

    <div class="grp">{t("ap_list")}
      {#if !s.items.length}<small>{t("ap_empty")}</small>{/if}
      {#each s.items as it (it.id)}
        <div class="item">
          <span><b>{it.name}</b><small>{t("ap_used", when(it.last_used_at))}</small></span>
          <button class="btn" onclick={() => void revoke(it)}>{t("ap_revoke")}</button>
        </div>
      {/each}
    </div>
  {/if}
{/if}

<style>
  .hint,small{color:var(--muted);font-size:0.8125rem;font-weight:400}
  .grp{display:grid;gap:0.5rem;font-size:0.8125rem;color:var(--muted);font-weight:600}
  .kv{display:flex;align-items:center;gap:0.5rem;font-weight:400;color:var(--ink);font-size:0.875rem;min-width:0}
  .kv span{min-width:6rem;color:var(--muted)}
  code{background:var(--fill);padding:0.25rem 0.5rem;border-radius:0.375rem;overflow-wrap:anywhere;user-select:all}
  .pw{font-size:1rem;letter-spacing:0.05em}
  .fresh{display:grid;gap:0.5rem;padding:0.875rem 1rem;border:1px solid var(--line);border-radius:0.75rem;background:var(--side)}
  .done{justify-self:start}
  .add{display:flex;gap:0.5rem;align-items:end;flex-wrap:wrap}
  .add label{display:grid;gap:0.25rem;font-size:0.8125rem;color:var(--muted);font-weight:600;flex:1;min-width:12rem}
  .add input{font-weight:400;color:var(--ink);font-size:0.9375rem}
  .item{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:0.375rem 0;border-bottom:1px solid var(--line);font-weight:400;color:var(--ink)}
  .item span{display:grid;gap:0.125rem}
  .msg{color:var(--muted)}
</style>
