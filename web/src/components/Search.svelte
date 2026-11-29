<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";
</script>

<div class="topbar">
  <label class="search"><Icon name="search" size={16} />
    <input data-search type="search" bind:value={store.query} placeholder={t("searchPh")} aria-label={t("search")} maxlength="200"
      onkeydown={(e) => { if (e.key === "Escape") store.query = ""; }} />
    <kbd aria-hidden="true">⌘K</kbd>
  </label>
</div>

<style>
  .topbar{display:flex;justify-content:flex-end}
  .search{display:flex;align-items:center;gap:0.5rem;background:var(--fill);border-radius:10px;padding:0 0.75rem;color:var(--muted);font-size:0.875rem;min-width:13.75rem}
  .search input{border:0;background:none;padding:0.5rem 0;flex:1;min-width:0;outline:none}
  kbd{font:inherit;font-size:0.6875rem}
  .search input:focus ~ kbd{display:none}
  @media (max-width:760px){kbd{display:none}}
</style>
