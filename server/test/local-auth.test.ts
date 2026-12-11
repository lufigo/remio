import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Mailer } from "../src/lib/mail.js";
import { setup, url } from "./helpers.js";

// Local accounts (D-075). Needs a real Postgres: set TEST_DATABASE_URL (see AGENTS.md); skipped otherwise.
const device = { name: "Test", platform: "ios", app_version: "1.0" };
const PW = "correct horse battery";

function fakeMailer() {
  const sent: { to: string; subject: string; text: string }[] = [];
  const m: Mailer & { sent: typeof sent; token(kind: string): string } = {
    enabled: true, sent,
    async send(to, subject, text) { sent.push({ to, subject, text }); },
    token(kind) {
      const hit = [...sent].reverse().map((s) => new RegExp(`#/${kind}/([\\w-]+)`).exec(s.text)).find(Boolean);
      if (!hit) throw new Error(`no ${kind} mail`);
      return hit[1]!;
    },
  };
  return m;
}
const tick = () => new Promise((r) => setTimeout(r, 50)); // links are mailed without awaiting

describe.skipIf(!url)("local accounts", () => {
  let h: Awaited<ReturnType<typeof setup>>;
  const mail = fakeMailer();
  beforeAll(async () => { h = await setup({ mailer: mail }); });
  beforeEach(async () => { await h.reset(); await h.pool.query("delete from app_settings"); mail.sent.length = 0; });
  afterAll(() => h.close());

  const post = (path: string, body: object, token?: string) => h.call("POST", path, body, token);
  const register = (email: string, name = email.split("@")[0]!) => post("/auth/register", { name, email, password: PW, device });
  const login = (email: string, password = PW) => post("/auth/login", { email, password, device });
  const admin = async () => (await register("admin@example.com")).body.access_token as string;

  it("the first account registers while sign-up is closed and becomes admin", async () => {
    const r = await register("Admin@Example.com");
    expect(r.status).toBe(200);
    const me = (await h.call("GET", "/me", undefined, r.body.access_token)).body;
    expect(me).toMatchObject({ role: "admin", email: "admin@example.com", has_password: true });
    expect((await register("bob@example.com")).status).toBe(403);
    expect((await h.call("GET", "/auth/config")).body).toMatchObject({ local: true, registration: false, mail: true });
  });

  it("open sign-up when the admin turns it on; one account per email", async () => {
    const a = await admin();
    expect((await h.call("PATCH", "/admin/auth", { registration: true }, a)).body.registration).toBe(true);
    expect((await register("bob@example.com")).status).toBe(200);
    expect((await register("BOB@example.com")).body.code).toBe("email_taken");
    expect((await post("/auth/register", { name: "x", email: "c@example.com", password: "short", device })).status).toBe(400);
  });

  it("a wrong password and an unknown email look the same, and repeated failures lock only that address", async () => {
    await admin();
    const wrong = await login("admin@example.com", "nope-nope-nope");
    const unknown = await login("nobody@example.com");
    expect([wrong.status, wrong.body.code]).toEqual([401, "invalid_credentials"]);
    expect([unknown.status, unknown.body.code]).toEqual([401, "invalid_credentials"]);
    for (let i = 0; i < 4; i++) await login("admin@example.com", "nope-nope-nope");
    // locked for this address: even the right password gets the same answer
    expect((await login("admin@example.com")).body.code).toBe("invalid_credentials");
    // the owner on another address is not locked out by a stranger
    const other = await h.app.inject({ method: "POST", url: "/api/v1/auth/login", remoteAddress: "203.0.113.7", payload: { email: "admin@example.com", password: PW, device } });
    expect(other.statusCode).toBe(200);
    await h.pool.query("update login_failures set locked_until = now() - interval '1 second'");
    expect((await login("admin@example.com")).status).toBe(200);
  });

  it("parallel wrong passwords all count", async () => {
    await admin();
    await Promise.all(Array.from({ length: 8 }, () => login("admin@example.com", "nope-nope-nope")));
    const r = await h.pool.query("select locked_until > now() as locked from login_failures");
    expect(r.rows[0].locked).toBe(true);
    expect((await login("admin@example.com")).status).toBe(401);
  });

  it("many addresses together lock the whole account", async () => {
    await admin();
    await h.pool.query("update users set failed_logins = 99, failed_since = now()");
    const from = (ip: string, password: string) =>
      h.app.inject({ method: "POST", url: "/api/v1/auth/login", remoteAddress: ip, payload: { email: "admin@example.com", password, device } });
    expect((await from("198.51.100.1", "nope-nope-nope")).statusCode).toBe(401);
    expect((await from("198.51.100.2", PW)).statusCode).toBe(401);
    expect((await h.pool.query("select locked_until > now() as l from users")).rows[0].l).toBe(true);
  });

  it("web sign-in needs the CSRF header and answers with cookies only", async () => {
    await admin();
    const bare = await h.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@example.com", password: PW } });
    expect(bare.statusCode).toBe(403);
    const r = await h.app.inject({
      method: "POST", url: "/api/v1/auth/login", headers: { "x-remio-csrf": "1" },
      payload: { email: "admin@example.com", password: PW },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().access_token).toBeUndefined();
    expect(String(r.headers["set-cookie"])).toMatch(/remio_at=.+HttpOnly/);
  });

  it("with email verification a new account waits for the link", async () => {
    const a = await admin();
    expect((await h.call("PATCH", "/admin/auth", { registration: true, verify_email: true }, a)).status).toBe(200);
    const r = await register("bob@example.com");
    expect([r.status, r.body.status]).toEqual([202, "verify_email"]);
    expect((await login("bob@example.com")).body.code).toBe("email_unverified");
    await tick();
    expect((await post("/auth/verify", { token: mail.token("verify") })).status).toBe(204);
    expect((await login("bob@example.com")).status).toBe(200);
    expect((await post("/auth/verify", { token: mail.token("verify") })).body.code).toBe("invalid_token");
  });

  it("an invitation creates a verified account once, even with sign-up closed", async () => {
    const a = await admin();
    const inv = await post("/admin/invites", { email: "Jana@Example.com", name: "Jana" }, a);
    expect(inv.status).toBe(201);
    expect(inv.body).toMatchObject({ email: "jana@example.com", sent: true });
    const token = /#\/invite\/([\w-]+)/.exec(inv.body.url)![1]!;
    expect(mail.token("invite")).toBe(token);
    expect((await post("/auth/invite/check", { token })).body).toMatchObject({ email: "jana@example.com", name: "Jana" });
    expect((await h.call("GET", "/admin/invites", undefined, a)).body).toHaveLength(1);
    const ok = await post("/auth/invite/accept", { token, name: "Jana N.", password: PW, device });
    expect(ok.status).toBe(200);
    expect((await post("/auth/invite/accept", { token, name: "Eve", password: PW, device })).body.code).toBe("invalid_token");
    expect((await login("jana@example.com")).status).toBe(200);
    expect((await post("/admin/invites", { email: "jana@example.com" }, a)).body.code).toBe("email_taken");
  });

  it("forgotten password: the same answer for any address, the link signs out every device", async () => {
    const a = await admin();
    const other = (await login("admin@example.com")).body.access_token;
    expect((await post("/auth/password/forgot", { email: "nobody@example.com" })).status).toBe(202);
    expect((await post("/auth/password/forgot", { email: "admin@example.com" })).status).toBe(202);
    await tick();
    expect(mail.sent.map((m) => m.to)).toEqual(["admin@example.com"]);
    const token = mail.token("reset");
    expect((await post("/auth/password/reset", { token, password: "a brand new password" })).status).toBe(204);
    expect((await h.call("GET", "/me", undefined, a)).status).toBe(401);
    expect((await h.call("GET", "/me", undefined, other)).status).toBe(401);
    expect((await login("admin@example.com")).status).toBe(401);
    expect((await login("admin@example.com", "a brand new password")).status).toBe(200);
    expect((await post("/auth/password/reset", { token, password: "and another one!" })).body.code).toBe("invalid_token");
  });

  it("the admin can hand over a reset link; only the newest one works", async () => {
    const a = await admin();
    await h.call("PATCH", "/admin/auth", { registration: true }, a);
    await register("bob@example.com");
    const bob = (await h.pool.query("select id from users where email = 'bob@example.com'")).rows[0].id;
    const first = (await post(`/admin/users/${bob}/reset-link`, {}, a)).body.url as string;
    const second = (await post(`/admin/users/${bob}/reset-link`, {}, a)).body.url as string;
    const tok = (u: string) => /#\/reset\/([\w-]+)/.exec(u)![1]!;
    expect((await post("/auth/password/reset", { token: tok(first), password: "bobs new password" })).body.code).toBe("invalid_token");
    expect((await post("/auth/password/reset", { token: tok(second), password: "bobs new password" })).status).toBe(204);
  });

  it("changing the password needs the current one and signs out the other devices", async () => {
    const a = await admin();
    const other = (await login("admin@example.com")).body.access_token;
    expect((await post("/me/password", { current_password: "wrong-wrong", new_password: "next password 1" }, a)).body.code).toBe("wrong_password");
    expect((await post("/me/password", { current_password: PW, new_password: "next password 1" }, a)).status).toBe(204);
    expect((await h.call("GET", "/me", undefined, a)).status).toBe(200);
    expect((await h.call("GET", "/me", undefined, other)).status).toBe(401);
    expect((await h.call("PATCH", "/me", { display_name: "Boss" }, a)).body.display_name).toBe("Boss");
  });

  it("a new password voids reset links issued before it", async () => {
    const a = await admin();
    await post("/auth/password/forgot", { email: "admin@example.com" });
    await tick();
    const token = mail.token("reset");
    expect((await post("/me/password", { current_password: PW, new_password: "next password 1" }, a)).status).toBe(204);
    expect((await post("/auth/password/reset", { token, password: "attacker password" })).body.code).toBe("invalid_token");
  });

  it("an OIDC account sets a first password only right after an OIDC sign-in on that device", async () => {
    await admin();
    const ok = await post("/auth/token", { code: "x3:fresh@example.com", code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb", device });
    const t = ok.body.access_token;
    await h.pool.query("update devices set signed_in_at = now() - interval '11 minutes' where id = $1", [ok.body.refresh_token.split(".")[0]]);
    expect((await post("/me/password", { new_password: "first password 1" }, t)).body.code).toBe("reauth_required");
    await h.pool.query("update devices set signed_in_at = now() where id = $1", [ok.body.refresh_token.split(".")[0]]);
    expect((await post("/me/password", { new_password: "first password 1" }, t)).status).toBe(204);
    expect((await login("fresh@example.com", "first password 1")).status).toBe(200);
  });

  it("an OIDC identity never takes over a local account with the same email", async () => {
    await admin();
    const r = await post("/auth/token", { code: "x1:admin@example.com", code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb", device });
    expect([r.status, r.body.code]).toEqual([409, "email_taken"]);
    const ok = await post("/auth/token", { code: "x2:other@example.com", code_verifier: "v".repeat(43), redirect_uri: "app.remio:/cb", device });
    expect(ok.status).toBe(200);
    expect((await h.call("GET", "/me", undefined, ok.body.access_token)).body).toMatchObject({ email: "other@example.com", oidc: true, has_password: false });
  });

  it("local accounts can be switched off only by an admin signed in through OIDC", async () => {
    const a = await admin();
    expect((await h.call("PATCH", "/admin/auth", { local: false }, a)).body.code).toBe("local_required");
    expect((await h.call("PATCH", "/admin/auth", { verify_email: true }, a)).status).toBe(200);
    // an OIDC admin may turn them off; then email and password stop working
    const o = await h.login("boss:boss@example.com");
    await h.pool.query("update users set role = 'admin' where oidc_sub = 'boss'");
    expect((await h.call("GET", "/admin/auth", undefined, o.access_token)).body.can_disable_local).toBe(true);
    expect((await h.call("PATCH", "/admin/auth", { local: false }, o.access_token)).body.local).toBe(false);
    expect((await login("admin@example.com")).body.code).toBe("local_disabled");
    expect((await h.call("GET", "/auth/config")).body).toMatchObject({ local: false, registration: false, oidc: { name: "TestID" } });
  });
});

describe.skipIf(!url)("without OIDC and SMTP", () => {
  let h: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { h = await setup({ oidc: null }); });
  beforeEach(async () => { await h.reset(); await h.pool.query("delete from app_settings"); });
  afterAll(() => h.close());

  it("only local accounts, links are handed over by the admin", async () => {
    const cfg = (await h.call("GET", "/auth/config")).body;
    expect(cfg).toMatchObject({ oidc: null, local: true, registration: true, mail: false });
    expect(cfg.issuer).toBeUndefined();
    expect((await h.app.inject({ method: "GET", url: "/api/v1/auth/web/login" })).statusCode).toBe(404);
    const a = (await h.call("POST", "/auth/register", { name: "A", email: "a@example.com", password: PW, device })).body.access_token;
    expect((await h.call("PATCH", "/admin/auth", { verify_email: true }, a)).body.code).toBe("smtp_required");
    expect((await h.call("POST", "/admin/invites", { email: "b@example.com" }, a)).body).toMatchObject({ sent: false });
    expect((await h.call("POST", "/auth/password/forgot", { email: "a@example.com" })).body).toEqual({ mail: false });
    expect((await h.call("GET", "/admin/stats", undefined, a)).body.services.idp).toBeUndefined();
  });
});
