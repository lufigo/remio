import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setup, url, waitFor } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;

describe.skipIf(!url)("web login (cookies) and static files", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const inject = (method: string, path: string, cookie = "", headers: Record<string, string> = {}) =>
    h.app.inject({ method: method as any, url: path, headers: { ...(cookie ? { cookie } : {}), ...headers } });
  const setCookies = (r: { headers: any }) => ([] as string[]).concat(r.headers["set-cookie"] ?? []);
  const nv = (setc: string[], name: string) => setc.find((c) => c.startsWith(`${name}=`))!;
  const pair = (c: string) => c.split(";")[0]!;
  const CSRF = { "x-remio-csrf": "1" };

  async function webLogin(sub = "alice", ret = "/admin/") {
    const start = await inject("GET", `/api/v1/auth/web/login?return=${encodeURIComponent(ret)}`);
    const state = new URL(start.headers.location as string).searchParams.get("state")!;
    const loginCookie = pair(nv(setCookies(start), "remio_login"));
    const cb = await inject("GET", `/api/v1/auth/web/callback?code=${sub}&state=${state}`, loginCookie);
    return { start, cb, state, loginCookie };
  }
  const session = (cb: { headers: any }) => {
    const c = setCookies(cb);
    return { at: pair(nv(c, "remio_at")), rt: pair(nv(c, "remio_rt")) };
  };

  it("sends the browser to the IdP with PKCE and keeps the secrets in a short-lived signed cookie", async () => {
    const r = await inject("GET", "/api/v1/auth/web/login");
    expect(r.statusCode).toBe(302);
    const loc = new URL(r.headers.location as string);
    expect(loc.origin).toBe("https://idp.example");
    expect(loc.searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/);
    expect(loc.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/v1/auth/web/callback");
    const c = nv(setCookies(r), "remio_login");
    expect(c).toMatch(/HttpOnly/); expect(c).toMatch(/SameSite=Lax/); expect(c).toMatch(/Max-Age=600/);
    expect(c).not.toContain(loc.searchParams.get("code_challenge")!); // verifier never leaves in clear
  });

  it("completes the login: strict HttpOnly session cookies, first user is admin, redirect back", async () => {
    const { cb } = await webLogin();
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe("/admin/");
    const c = setCookies(cb);
    expect(nv(c, "remio_at")).toMatch(/HttpOnly; SameSite=Strict/);
    expect(nv(c, "remio_at")).toMatch(/Path=\/api;/);
    expect(nv(c, "remio_rt")).toMatch(/Path=\/api\/v1\/auth;/);
    expect(nv(c, "remio_login")).toMatch(/Max-Age=0/);
    const me = await inject("GET", "/api/v1/me", session(cb).at);
    expect(me.json()).toMatchObject({ display_name: "alice", role: "admin" });
    expect((await h.pool.query("select platform from devices")).rows[0].platform).toBe("web");
  });

  it("rejects forged, missing or mismatched login state", async () => {
    const { start, state, loginCookie } = await webLogin("bob");
    expect((await inject("GET", `/api/v1/auth/web/callback?code=x&state=${state}`)).statusCode).toBe(401); // no cookie
    expect((await inject("GET", `/api/v1/auth/web/callback?code=x&state=other`, loginCookie)).statusCode).toBe(401); // wrong state
    const [payload] = loginCookie.split("=")[1]!.split(".");
    expect((await inject("GET", `/api/v1/auth/web/callback?code=x&state=${state}`, `remio_login=${payload}.AAAA`)).statusCode).toBe(401); // bad signature
    const forged = Buffer.from(JSON.stringify({ state: "s", verifier: "v", ret: "/" })).toString("base64url");
    expect((await inject("GET", `/api/v1/auth/web/callback?code=x&state=s`, `remio_login=${forged}.${loginCookie.split(".")[1]}`)).statusCode).toBe(401); // payload swapped
    void start;
  });

  it("only returns to same-origin paths", async () => {
    for (const ret of ["//evil.example", "https://evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      expect((await webLogin("carol", ret)).cb.headers.location).toBe("/");
    }
    expect((await webLogin("carol", "/admin/#/users")).cb.headers.location).toBe("/admin/#/users");
  });

  it("cookie sessions need the CSRF header for unsafe methods, reads do not", async () => {
    const { at } = session((await webLogin()).cb);
    expect((await inject("GET", "/api/v1/me", at)).statusCode).toBe(200);
    const noHeader = await h.app.inject({ method: "PATCH", url: "/api/v1/me", headers: { cookie: at, "content-type": "application/json" }, payload: { locale: "en" } });
    expect(noHeader.statusCode).toBe(403);
    expect(noHeader.json().code).toBe("csrf");
    const ok = await h.app.inject({ method: "PATCH", url: "/api/v1/me", headers: { cookie: at, "content-type": "application/json", ...CSRF }, payload: { locale: "en" } });
    expect(ok.statusCode).toBe(200);
  });

  it("refreshes through the cookie, rotates it and treats a replay as theft", async () => {
    const { rt, at } = session((await webLogin()).cb);
    expect((await inject("POST", "/api/v1/auth/refresh", rt)).statusCode).toBe(403); // no CSRF header
    const r1 = await inject("POST", "/api/v1/auth/refresh", rt, CSRF);
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).not.toHaveProperty("refresh_token"); // tokens never in the body for browsers
    const fresh = session(r1);
    expect(fresh.rt).not.toBe(rt);
    expect((await inject("GET", "/api/v1/me", fresh.at)).statusCode).toBe(200);

    const replay = await inject("POST", "/api/v1/auth/refresh", rt, CSRF);
    expect(replay.statusCode).toBe(401);
    expect(nv(setCookies(replay), "remio_at")).toMatch(/Max-Age=0/); // dead session cookies are cleared
    expect((await inject("GET", "/api/v1/me", fresh.at)).statusCode).toBe(401); // whole device revoked
    void at;
  });

  it("logout revokes the device and clears the cookies", async () => {
    const { at } = session((await webLogin()).cb);
    expect((await inject("POST", "/api/v1/auth/logout", at)).statusCode).toBe(403);
    const out = await inject("POST", "/api/v1/auth/logout", at, CSRF);
    expect(out.statusCode).toBe(204);
    expect(nv(setCookies(out), "remio_rt")).toMatch(/Max-Age=0/);
    expect((await inject("GET", "/api/v1/me", at)).statusCode).toBe(401);
  });

  it("opens the event stream with the cookie", async () => {
    const { at } = session((await webLogin()).cb);
    const base = await h.listen();
    const ctl = new AbortController();
    const res = await fetch(`${base}/sync/events`, { headers: { cookie: at }, signal: ctl.signal });
    expect(res.status).toBe(200);
    let text = "";
    const reader = res.body!.getReader();
    void (async () => { try { for (;;) { const r = await reader.read(); if (r.done) break; text += new TextDecoder().decode(r.value); } } catch { /* abort */ } })();
    await waitFor(() => text.includes("event: seq"));
    ctl.abort();
  });

  it("serves the pages with a strict CSP and no path traversal", async () => {
    const page = await inject("GET", "/admin/");
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self' 'wasm-unsafe-eval';"); // WebAssembly only, never eval
    expect(page.headers["content-security-policy"]).not.toContain("'unsafe-eval'");
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(page.headers["x-frame-options"]).toBe("DENY");
    expect(page.body).not.toMatch(/<script(?![^>]*src=)/); // no inline script
    expect((await inject("GET", "/admin")).statusCode).toBe(301); // trailing slash redirect
    expect(page.body).toContain("/#/admin/overview"); // the administration lives in the web app now
    for (const p of ["/..%2f..%2fetc%2fpasswd", "/%2e%2e/%2e%2e/etc/passwd", "/admin/..%2f..%2fpackage.json"]) {
      expect([400, 404]).toContain((await inject("GET", p)).statusCode);
    }
    const api = await inject("GET", "/health");
    expect(api.headers["content-security-policy"]).toBeUndefined();
    expect(api.headers["x-content-type-options"]).toBe("nosniff");
  });
});
