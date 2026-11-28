<script lang="ts">
  import { t } from "../lib/i18n.svelte";
</script>

<div class="wrap">
  <div class="card">
    <h1>remio</h1>
    <p>{t("loginHint")}</p>
    <a class="btn primary" href="/api/v1/auth/web/login?return=/">{t("login")}</a>
  </div>
</div>

<style>
  .wrap{min-height:100%;display:grid;place-items:center;padding:20px}
  .card{border:1px solid var(--line);border-radius:14px;padding:28px;max-width:380px;display:grid;gap:14px;text-align:center}
  h1{font-size:26px;letter-spacing:-.02em}
  p{color:var(--muted)}
</style>
