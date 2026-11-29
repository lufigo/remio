<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import Icon from "./Icon.svelte";
</script>

<div class="wrap">
  <div class="card">
    <span class="logo big"><Icon name="check" size={30} /></span>
    <h1>remio</h1>
    <p class="tag">{t("tagline")}</p>
    <a class="go" href="/api/v1/auth/web/login?return=/">{t("login")}</a>
    <p class="note">{t("loginNote")}</p>
  </div>
</div>

<style>
  .wrap{min-height:100%;display:grid;place-items:center;padding:1.5rem;background:var(--fill)}
  .card{width:100%;max-width:25rem;background:var(--bg);border-radius:22px;padding:2.5rem 2rem;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.08)}
  .big{width:56px;height:56px;border-radius:16px;margin:0 auto 1.25rem}
  .big :global(.i){stroke-width:2.6}
  h1{font-size:1.625rem;font-weight:800;letter-spacing:-.02em}
  .tag{color:var(--muted);margin:0.375rem 0 1.75rem;font-size:0.9375rem}
  .go{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:12px;background:var(--accent);color:#fff;font-size:1rem;font-weight:600;text-decoration:none;transition:transform 140ms var(--ease-out),background-color 140ms ease}
  .go:active{transform:scale(.97)}
  .note{color:var(--muted);font-size:0.75rem;margin-top:1.25rem;line-height:1.5}
  /* the card eases in once per visit; a keyboard-free, rare screen, so motion is fine here */
  .card{transition:opacity 240ms var(--ease-out),transform 240ms var(--ease-out)}
  @starting-style{.card{opacity:0;transform:translateY(8px)}}
  @media (prefers-reduced-motion:reduce){.go:active{transform:none}@starting-style{.card{transform:none}}}
</style>
