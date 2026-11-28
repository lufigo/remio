// shortcut: plain JS, no build step, until the web client framework is chosen (DESIGN.md). Replace with the real client then.
const TEXT = {
  cs: {
    title: "Administrace", overview: "Přehled", users: "Uživatelé", devices: "Zařízení", backup: "Zálohy a export",
    back: "← Zpět do aplikace", login: "Přihlásit se přes PocketID", loginHint: "Pro administraci se přihlas.",
    forbidden: "K administraci nemáš oprávnění.", error: "Něco se nepovedlo.", reload: "Načíst znovu",
    instance: "Stav instance", usersN: "Uživatelé", activeBlocked: (a, b) => `${a} aktivní, ${b} zablokován`,
    tasks: "Úkoly", doneN: (n) => `${n} vyřízených`, attachments: "Přílohy", ofDisk: (a, b) => `${a} z ${b} na disku`,
    lastSync: "Poslední sync", services: "Stav služeb", maintenance: "Údržba", purgeDue: "Smazané položky k vyčištění",
    purgeNext: "Nejbližší úklid", version: "Verze serveru", none: "–",
    svc_api: "API a synchronizace", svc_database: "Databáze", svc_idp: "PocketID", svc_apns: "Push APNs", svc_fcm: "Push FCM",
    ok: "V provozu", warn: "Pozor", down: "Nedostupné",
    user: "Uživatel", role: "Role", lists: "Seznamy", devs: "Zařízení", activity: "Poslední aktivita", status: "Stav",
    admin: "Administrátor", userRole: "Uživatel", active: "Aktivní", blocked: "Zablokován",
    promote: "Povýšit na admina", demote: "Odebrat admina", block: "Zablokovat", unblock: "Odblokovat",
    usersHint: "Účty se zakládají přihlášením přes PocketID. První přihlášený je administrátor. Zablokovaný uživatel se nemůže přihlásit a jeho zařízení se odhlásí. Data zůstanou zachována.",
    confirmBlock: (n) => `Zablokovat uživatele ${n}? Jeho zařízení se odhlásí.`,
    confirmRole: (n) => `Změnit roli uživatele ${n}?`,
    last_admin: "Musí zůstat alespoň jeden aktivní administrátor.",
    device: "Zařízení", push: "Push", appVersion: "Verze", logout: "Odhlásit", noPush: "Bez push",
    devicesHint: "Odhlášením se zařízení zruší token a při dalším spuštění se musí přihlásit znovu. Zařízení bez push dostávají připomínky jen lokálně.",
    confirmLogout: (n) => `Odhlásit zařízení ${n}?`,
    backupHint: "Plánované zálohy zajišťuje hostitel (cron nebo Docker volume). Tady najdeš ruční export a návod k obnově.",
    exportAll: "Úplný export", exportAllHint: "Všechna data všech uživatelů jako JSON včetně příloh v archivu ZIP.",
    exportUser: "Export dat uživatele", exportUserHint: "Každý uživatel si stáhne jen svoje data v nastavení. Tady to můžeš udělat za něj.",
    download: "Stáhnout", cleanup: "Spustit úklid", cleanupHint: "Fyzicky smaže položky smazané před více než 30 dny a jejich soubory. Běží i automaticky každých 6 hodin.",
    cleanupStarted: "Úklid běží, přehled se obnoví za chvíli.", never: "nikdy",
    lastBackup: "Poslední záloha", lastCleanup: "Poslední úklid", cleanedRows: (n) => `${n} záznamů`,
    howTitle: "Záloha a obnova", howHint: "Na hostiteli v adresáři s docker-compose.yml. Podrobně v docs/OPERATIONS.md.",
  },
  en: {
    title: "Administration", overview: "Overview", users: "Users", devices: "Devices", backup: "Backups and export",
    back: "← Back to the app", login: "Sign in with PocketID", loginHint: "Sign in to open the administration.",
    forbidden: "You do not have access to the administration.", error: "Something went wrong.", reload: "Reload",
    instance: "Instance status", usersN: "Users", activeBlocked: (a, b) => `${a} active, ${b} blocked`,
    tasks: "Tasks", doneN: (n) => `${n} completed`, attachments: "Attachments", ofDisk: (a, b) => `${a} of ${b} on disk`,
    lastSync: "Last sync", services: "Services", maintenance: "Maintenance", purgeDue: "Deleted items due for cleanup",
    purgeNext: "Next cleanup", version: "Server version", none: "–",
    svc_api: "API and sync", svc_database: "Database", svc_idp: "PocketID", svc_apns: "Push APNs", svc_fcm: "Push FCM",
    ok: "Running", warn: "Warning", down: "Unavailable",
    user: "User", role: "Role", lists: "Lists", devs: "Devices", activity: "Last activity", status: "Status",
    admin: "Administrator", userRole: "User", active: "Active", blocked: "Blocked",
    promote: "Make admin", demote: "Remove admin", block: "Block", unblock: "Unblock",
    usersHint: "Accounts are created by signing in through PocketID. The first user to sign in is the administrator. A blocked user cannot sign in and their devices are signed out. Their data is kept.",
    confirmBlock: (n) => `Block ${n}? Their devices will be signed out.`,
    confirmRole: (n) => `Change the role of ${n}?`,
    last_admin: "At least one active administrator must remain.",
    device: "Device", push: "Push", appVersion: "Version", logout: "Sign out", noPush: "No push",
    devicesHint: "Signing out revokes the device token, it has to sign in again on next launch. Devices without push get reminders locally only.",
    confirmLogout: (n) => `Sign out ${n}?`,
    backupHint: "Scheduled backups are handled by the host (cron or a Docker volume). Here you find the manual export and the restore guide.",
    exportAll: "Full export", exportAllHint: "All data of all users as JSON, with attachments, in a ZIP archive.",
    exportUser: "Export a user's data", exportUserHint: "Every user can download their own data in settings. Here you can do it on their behalf.",
    download: "Download", cleanup: "Run cleanup", cleanupHint: "Permanently removes items deleted more than 30 days ago and their files. Also runs automatically every 6 hours.",
    cleanupStarted: "Cleanup is running, the overview refreshes shortly.", never: "never",
    lastBackup: "Last backup", lastCleanup: "Last cleanup", cleanedRows: (n) => `${n} records`,
    howTitle: "Backup and restore", howHint: "On the host, in the directory with docker-compose.yml. Details in docs/OPERATIONS.md.",
  },
};
const lang = (navigator.language || "cs").toLowerCase().startsWith("cs") ? "cs" : "en";
const t = (k, ...a) => { const v = TEXT[lang][k] ?? k; return typeof v === "function" ? v(...a) : v; };
document.documentElement.lang = lang;
document.title = `remio – ${t("title")}`;

// Builds DOM with text nodes only: server data is never parsed as HTML.
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null) e.append(kid instanceof Node ? kid : String(kid));
  return e;
};

class AuthError extends Error {}
class ApiError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

let refreshing = null; // one refresh at a time: a second concurrent use of the rotated token would revoke the session
const refresh = () => (refreshing ??= fetch("/api/v1/auth/refresh", { method: "POST", credentials: "same-origin", headers: { "x-remio-csrf": "1" } })
  .then((r) => r.ok).catch(() => false).finally(() => { refreshing = null; }));

async function api(path, { method = "GET", body } = {}, retry = true) {
  const res = await fetch(`/api/v1${path}`, {
    method, credentials: "same-origin",
    headers: { "x-remio-csrf": "1", ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    if (retry && (await refresh())) return api(path, { method, body }, false);
    throw new AuthError();
  }
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).code);
  return res.status === 204 ? null : res.json();
}

const bytes = (n) => {
  if (n == null) return t("none");
  const u = ["B", "kB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: n < 10 && i ? 1 : 0 }).format(n)} ${u[i]}`;
};
const rel = (iso) => {
  if (!iso) return t("never");
  const s = (new Date(iso) - Date.now()) / 1000;
  const f = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  for (const [unit, sec] of [["day", 86400], ["hour", 3600], ["minute", 60]]) if (Math.abs(s) >= sec) return f.format(Math.round(s / sec), unit);
  return f.format(Math.round(s), "second");
};
const date = (iso) => (iso ? new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(new Date(iso)) : t("none"));

const app = document.getElementById("app");
const screen = (...kids) => app.replaceChildren(...kids);
const login = () => screen(el("div", { class: "center" }, el("div", { class: "card narrow" },
  el("h1", {}, "remio"), el("p", { class: "muted" }, t("loginHint")),
  el("a", { class: "btn primary", href: "/api/v1/auth/web/login?return=/admin/" }, t("login")))));
const message = (text) => screen(el("div", { class: "center" }, el("div", { class: "card narrow" }, el("p", {}, text),
  el("a", { class: "btn", href: "/" }, t("back")))));

const PAGES = { overview: overview, users: usersPage, devices: devicesPage, backup: backupPage };
let counts = {};

function shell(page, ...content) {
  const link = (id) => el("a", { href: `#/${id}`, "aria-current": id === page ? "page" : null },
    el("span", {}, t(id)), counts[id] != null ? el("span", { class: "count" }, counts[id]) : null);
  screen(el("div", { class: "layout" },
    el("nav", { class: "side" }, el("div", { class: "brand" }, "remio Admin"),
      el("div", { class: "nav" }, ["overview", "users", "devices", "backup"].map(link)),
      el("a", { class: "back", href: "/" }, t("back"))),
    el("main", {}, ...content)));
}

const pill = (s) => el("span", { class: `pill ${s}` }, t(s));
const stat = (label, n, sub, bar) => el("div", { class: "card stat" }, el("div", { class: "l" }, label), el("div", { class: "n" }, n),
  el("div", { class: "l" }, sub),
  bar != null ? el("div", { class: "bar" }, el("i")) : null);

async function overview() {
  const s = await api("/admin/stats");
  counts = { ...counts, users: s.users };
  const used = s.disk_total_bytes ? Math.min(100, (s.attachments_bytes / s.disk_total_bytes) * 100) : null;
  const diskCard = stat(t("attachments"), bytes(s.attachments_bytes), t("ofDisk", bytes(s.attachments_bytes), bytes(s.disk_total_bytes)), used);
  if (used != null) diskCard.querySelector(".bar > i").style.width = `${used}%`; // CSSOM is allowed by the CSP, inline style attributes are not
  const sync = s.last_sync ? `${rel(s.last_sync.at)}` : t("none");
  shell("overview", el("h1", {}, t("overview")),
    el("div", { class: "grid" },
      stat(t("usersN"), s.users, t("activeBlocked", s.users_active, s.users_blocked)),
      stat(t("tasks"), s.tasks, t("doneN", s.done_tasks)), diskCard,
      stat(t("lastSync"), sync, s.last_sync ? `${s.last_sync.device} · ${s.last_sync.user}` : "")),
    el("div", { class: "card" }, el("h3", {}, t("services")),
      Object.entries(s.services).map(([k, v]) => el("div", { class: "svc" }, el("span", {}, t(`svc_${k}`)), pill(v)))),
    el("div", { class: "card" }, el("h3", {}, t("maintenance")),
      el("div", { class: "svc" }, el("span", {}, t("purgeDue")), el("span", {}, s.pending_purge)),
      el("div", { class: "svc" }, el("span", {}, t("purgeNext")), el("span", {}, date(s.next_purge_at))),
      el("div", { class: "svc" }, el("span", {}, t("lastCleanup")), el("span", {}, s.last_cleanup ? `${rel(s.last_cleanup.at)}, ${t("cleanedRows", s.last_cleanup.rows)}` : t("never"))),
      el("div", { class: "svc" }, el("span", {}, t("lastBackup")), el("span", {}, rel(s.last_backup_at))),
      el("div", { class: "svc" }, el("span", {}, t("version")), el("span", {}, s.version))));
}

async function usersPage() {
  const rows = await api("/admin/users");
  counts = { ...counts, users: rows.length };
  const change = async (u, body, confirmText, errBox) => {
    if (!confirm(confirmText)) return;
    try { await api(`/admin/users/${u.id}`, { method: "PATCH", body }); await render(); }
    catch (e) { errBox.textContent = e instanceof ApiError && TEXT[lang][e.code] ? t(e.code) : t("error"); errBox.hidden = false; }
  };
  const errBox = el("div", { class: "msg", hidden: true, role: "alert" });
  shell("users", el("h1", {}, t("users")), el("p", { class: "muted" }, t("usersHint")), errBox,
    el("table", {}, el("thead", {}, el("tr", {}, ["user", "role", "lists", "devs", "activity", "status", ""].map((k) => el("th", {}, k && t(k))))),
      el("tbody", {}, rows.map((u) => el("tr", {},
        el("td", {}, u.display_name), el("td", {}, u.role === "admin" ? t("admin") : t("userRole")),
        el("td", {}, u.lists), el("td", {}, u.devices), el("td", {}, rel(u.last_seen_at)),
        el("td", {}, el("span", { class: `pill ${u.status === "active" ? "ok" : "down"}` }, t(u.status))),
        el("td", {}, el("div", { class: "actions" },
          el("button", { class: "btn", onclick: () => change(u, { role: u.role === "admin" ? "user" : "admin" }, t("confirmRole", u.display_name), errBox) },
            u.role === "admin" ? t("demote") : t("promote")),
          el("button", { class: `btn ${u.status === "active" ? "danger" : ""}`,
            onclick: () => change(u, { status: u.status === "active" ? "blocked" : "active" }, t("confirmBlock", u.display_name), errBox) },
            u.status === "active" ? t("block") : t("unblock")))))))));
}

async function devicesPage() {
  const rows = await api("/admin/devices");
  counts = { ...counts, devices: rows.length };
  shell("devices", el("h1", {}, t("devices")), el("p", { class: "muted" }, t("devicesHint")),
    el("table", {}, el("thead", {}, el("tr", {}, ["device", "user", "push", "appVersion", "lastSync", ""].map((k) => el("th", {}, k && t(k))))),
      el("tbody", {}, rows.map((d) => el("tr", {},
        el("td", {}, `${d.name} · ${d.platform}`), el("td", {}, d.user_display_name),
        el("td", {}, d.push_provider === "none" ? t("noPush") : d.push_provider.toUpperCase()),
        el("td", {}, d.app_version ?? t("none")), el("td", {}, rel(d.last_sync_at)),
        el("td", {}, el("button", { class: "btn danger", onclick: async () => {
          if (!confirm(t("confirmLogout", `${d.name} (${d.user_display_name})`))) return;
          await api(`/admin/devices/${d.id}`, { method: "DELETE" }); await render();
        } }, t("logout"))))))));
}

async function backupPage() {
  const [s, people] = await Promise.all([api("/admin/stats"), api("/admin/users")]);
  const pick = el("select", { "aria-label": t("exportUser") }, people.map((u) => el("option", { value: u.id }, u.display_name)));
  const userLink = el("a", { class: "btn", href: `/api/v1/admin/export?user_id=${pick.value}`, download: true }, t("download"));
  pick.addEventListener("change", () => userLink.setAttribute("href", `/api/v1/admin/export?user_id=${encodeURIComponent(pick.value)}`));
  const note = el("p", { class: "muted", hidden: true, role: "status" }, t("cleanupStarted"));
  const run = el("button", { class: "btn", onclick: async () => {
    await api("/admin/cleanup", { method: "POST" });
    note.hidden = false;
    setTimeout(render, 2500);
  } }, t("cleanup"));
  const cmd = "./ops/backup.sh\n./ops/restore.sh backups/db-<stamp>.dump backups/data-<stamp>.tar --yes";
  shell("backup", el("h1", {}, t("backup")), el("p", { class: "muted" }, t("backupHint")),
    el("div", { class: "card" }, el("h3", {}, t("exportAll")), el("p", { class: "muted" }, t("exportAllHint")),
      el("p", {}, el("a", { class: "btn", href: "/api/v1/admin/export", download: true }, t("download")))),
    el("div", { class: "card" }, el("h3", {}, t("exportUser")), el("p", { class: "muted" }, t("exportUserHint")),
      el("div", { class: "actions" }, pick, userLink)),
    el("div", { class: "card" }, el("h3", {}, t("cleanup")), el("p", { class: "muted" }, t("cleanupHint")),
      el("p", {}, `${t("purgeDue")}: ${s.pending_purge}`), el("div", { class: "actions" }, run), note),
    el("div", { class: "card" }, el("h3", {}, t("howTitle")), el("p", { class: "muted" }, t("howHint")),
      el("p", {}, `${t("lastBackup")}: ${rel(s.last_backup_at)}`), el("pre", {}, cmd)));
}

async function render() {
  const page = location.hash.replace(/^#\//, "") || "overview";
  try { await (PAGES[page] ?? overview)(); }
  catch (e) {
    if (e instanceof AuthError) return login();
    if (e instanceof ApiError && e.status === 403) return message(t("forbidden"));
    message(t("error"));
  }
}
addEventListener("hashchange", render);
render();
