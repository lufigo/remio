<script lang="ts">
  import { api } from "../../lib/api";
  import { rel, day, ta, type Push } from "../../lib/admin";
  import { i18n } from "../../lib/i18n.svelte";
  import Icon from "../Icon.svelte";

  let { initial }: { initial: Push } = $props();
  const DOCS = "https://lufigo.github.io/remio/docs/server/push-relay/";
  let fresh = $state<Push | null>(null);
  let busy = $state(false), failed = $state(false);
  const p = $derived(fresh ?? initial);

  async function recheck() {
    busy = true; failed = false;
    try { fresh = await api<Push>("/admin/push/check", { method: "POST" }); } catch { failed = true; }
    busy = false;
  }

  const n = (x: number) => new Intl.NumberFormat(i18n.lang).format(x);
  const of = (a: number, b: number) => ta("nOf", n(a), n(b));
  const off = $derived(p.channels.apns === "off" && p.channels.fcm === "off");
  const own = $derived(!off && p.channels.apns !== "relay" && p.channels.fcm !== "relay");
  const relayDown = $derived(p.relay?.status === "down");
  const info = $derived(p.relay?.info ?? null);
  const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
  // the most urgent thing wins; reminders keep working in every case (D-006)
  const notice = $derived.by((): { kind: "bad" | "warn" | "info"; text: string; link: string } | null => {
    if (off) return { kind: "info", text: ta("pushOffText"), link: ta("howTo") };
    if (relayDown) return { kind: "bad", text: ta("relayDownText"), link: ta("docs") };
    if (p.down.length) return { kind: "bad", text: ta("keyDownText", p.down.map((x) => x.toUpperCase()).join(", ")), link: ta("docs") };
    if (!info) return p.relay?.status === "warn" ? { kind: "warn", text: ta("relayLimitText"), link: ta("docs") } : null;
    const { usage: u, limits: l } = info;
    if (u.pushes_today >= l.pushes_per_day) return { kind: "bad", text: ta("pushesFullText"), link: ta("plans") };
    if (u.devices >= l.devices) return { kind: "warn", text: ta("devicesFullText"), link: ta("plans") };
    if (ratio(u.devices, l.devices) >= 0.8) return { kind: "warn", text: ta("devicesNearText", of(u.devices, l.devices)), link: ta("plans") };
    if (ratio(u.pushes_today, l.pushes_per_day) >= 0.8) return { kind: "warn", text: ta("pushesNearText", of(u.pushes_today, l.pushes_per_day)), link: ta("plans") };
    return p.relay?.status === "warn" ? { kind: "warn", text: ta("relayLimitText"), link: ta("docs") } : null;
  });

  const sum = (k: "sent" | "errors") => p.days.reduce((a, d) => a + d[k], 0);
  const top = $derived(Math.max(1, ...p.days.map((d) => d.sent + d.errors)));
  const channel = (c: "apns" | "fcm") => {
    const mode = p.channels[c];
    if (mode === "off") return { dot: "none", text: ta("ch_off") };
    if (p.down.includes(c)) return { dot: "down", text: ta("down") };
    return { dot: "", text: ta(`ch_${mode}`) };
  };
</script>

{#snippet meter(label: string, used: number, limit: number)}
  <div class="svc"><span>{label}</span><span>{of(used, limit)}</span></div>
  <div class="meter" class:warn={ratio(used, limit) >= 0.8} class:full={used >= limit}><i style:width="{Math.min(100, ratio(used, limit) * 100)}%"></i></div>
{/snippet}

<section class="card notif" aria-label={ta("notifications")}>
  <div class="phead">
    <h3>{ta("notifications")}</h3>
    <span class="tag" class:bad={relayDown} class:acc={!relayDown && !off}>{relayDown ? ta("relayDown") : off ? ta("ch_off") : own ? ta("modeOwn") : ta("ch_relay")}</span>
    {#if !off}
      <span class="ago">{p.checked_at ? ta(relayDown && info ? "lastAnswer" : "checkedAt", rel(relayDown && info ? info.at : p.checked_at)) : ""}</span>
      <button class="btn sm" onclick={recheck} disabled={busy}><Icon name="repeat" size={14} />{ta(busy ? "checking" : "checkNow")}</button>
    {/if}
  </div>
  {#if failed}<p class="msg" role="alert">{ta("error")}</p>{/if}
  {#if notice}
    <div class="alert {notice.kind}" role={notice.kind === "info" ? "status" : "alert"}>
      <span>{notice.text}</span><a href={DOCS} target="_blank" rel="noopener">{notice.link}</a>
    </div>
  {/if}
  <div class="cols">
    <div>
      <h4>{ta("channels")}</h4>
      {#each ["apns", "fcm"] as const as c (c)}
        {@const s = channel(c)}
        <div class="svc"><span>{ta(`ch_name_${c}`)}</span><span class="pill {s.dot}">{s.text}</span></div>
      {/each}
      <div class="svc"><span>UnifiedPush</span><span class="pill">{ta("ch_direct")}</span></div>
    </div>
    {#if p.relay}
      <div>
        <h4>Push relay</h4>
        <div class="svc"><span>{ta("connection")}</span><span class="pill {p.relay.status}">{ta(`relay_${p.relay.status}`)}</span></div>
        {#if info}
          {#if info.plan}<div class="svc"><span>{ta("plan")}</span><span>{ta(info.plan === "paid" ? "plan_paid" : "plan_free")}</span></div>{/if}
          {#if info.paid_until}<div class="svc"><span>{ta("paidUntil")}</span><span>{day(info.paid_until)}</span></div>{/if}
          {@render meter(ta("relayDevices"), info.usage.devices, info.limits.devices)}
          {#if relayDown}<div class="svc"><span>{ta("pushesToday")}</span><span>{ta("unknown")}</span></div>
          {:else}{@render meter(ta("pushesToday"), info.usage.pushes_today, info.limits.pushes_per_day)}{/if}
        {/if}
      </div>
    {/if}
    <div>
      <h4>{ta("pushDevices")}</h4>
      {#if p.channels.apns !== "off"}<div class="svc"><span>Apple</span><span>{n(p.devices.apns)}</span></div>{/if}
      {#if p.channels.fcm !== "off"}<div class="svc"><span>Android (FCM)</span><span>{n(p.devices.fcm)}</span></div>{/if}
      <div class="svc"><span>UnifiedPush</span><span>{n(p.devices.unifiedpush)}</span></div>
      <div class="svc"><span>{ta("noPushDevices")}</span><span>{n(p.devices.none)}</span></div>
    </div>
  </div>
  {#if sum("sent") + sum("errors") > 0}
    <div class="cols history">
      <div>
        <h4>{ta("sent30")}</h4>
        <div class="chart" role="img" aria-label={ta("chartLabel", n(sum("sent")), n(sum("errors")))}>
          {#each p.days as d (d.day)}
            <span title={ta("chartDay", day(d.day), n(d.sent), n(d.errors))}>
              <s style:height="{(d.errors / top) * 100}%"></s><b style:height="{(d.sent / top) * 100}%"></b>
            </span>
          {/each}
        </div>
        <div class="axis"><span>{ta("ago30")}</span><span>{ta("today")}</span></div>
      </div>
      <div>
        <h4>{ta("counts")}</h4>
        <div class="svc"><span>{ta("today")}</span><span>{n(p.days.at(-1)?.sent ?? 0)}</span></div>
        <div class="svc"><span>{ta("last30")}</span><span>{n(sum("sent"))}</span></div>
        <div class="svc"><span class="pill down">{ta("errors30")}</span><span>{n(sum("errors"))}</span></div>
      </div>
    </div>
    <p class="hint">{ta("countHint")}</p>
  {/if}
</section>

<style>
  .notif{margin-bottom:0.75rem}
  .notif.card{gap:0}
  .phead{display:flex;align-items:center;gap:0.625rem;flex-wrap:wrap;margin-bottom:0.875rem}
  .phead h3{margin:0}
  .ago{margin-left:auto;font-size:0.8125rem;color:var(--muted)}
  .phead .btn{display:inline-flex;align-items:center;gap:0.375rem}
  .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(17.5rem,100%),1fr));gap:1.75rem;font-variant-numeric:tabular-nums}
  h4{margin:0 0 0.25rem;font-size:0.75rem;font-weight:600;color:var(--muted)}
  .pill.none::before{background:var(--check)}
  .meter{height:6px;border-radius:99px;background:var(--fill);overflow:hidden;margin:2px 0 6px}
  .meter i{display:block;height:100%;background:var(--accent);border-radius:99px}
  .meter.warn i{background:var(--orange)}.meter.full i{background:var(--red)}
  .alert{display:flex;flex-wrap:wrap;gap:0.375rem 1rem;justify-content:space-between;border-radius:10px;padding:0.6875rem 0.875rem;margin-bottom:0.875rem;font-size:0.875rem;background:var(--fill)}
  .alert.warn{background:color-mix(in srgb,var(--orange) 14%,var(--bg))}
  .alert.bad{background:color-mix(in srgb,var(--red) 14%,var(--bg))}
  .alert span{flex:1 1 16rem}
  .alert a{color:inherit;font-weight:600;white-space:nowrap}
  .history{grid-template-columns:minmax(0,2fr) minmax(13.75rem,1fr);border-top:1px solid var(--line);margin-top:1.125rem;padding-top:0.875rem}
  .chart{display:flex;align-items:flex-end;gap:3px;height:6rem;margin-top:0.375rem}
  .chart span{flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%;gap:1px}
  .chart b{display:block;background:var(--accent);border-radius:2px 2px 0 0}
  .chart s{display:block;background:var(--red)}
  .axis{display:flex;justify-content:space-between;font-size:0.75rem;color:var(--muted);margin-top:0.375rem}
  .hint{margin:0.625rem 0 0;font-size:0.8125rem;color:var(--muted)}
  @media (max-width:760px){.history{grid-template-columns:minmax(0,1fr)}.ago{width:100%;margin-left:0;order:3}}
</style>
