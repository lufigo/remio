import { describe, expect, it } from "vitest";
import { loadConfig, oidcEnabled } from "../src/config.js";
import { normalizeEmail } from "../src/lib/oidc.js";
import { checkPassword, hashPassword } from "../src/lib/password.js";

const ok = {
  DATABASE_URL: "postgres://u:p@db/x", PUBLIC_URL: "https://a.example", OIDC_ISSUER: "https://id.example",
  OIDC_CLIENT_ID: "remio", OIDC_CLIENT_SECRET: "s3cret", TOKEN_SIGNING_KEY: "k".repeat(32),
};

describe("config", () => {
  it("fails on missing env", () => {
    expect(() => loadConfig({})).toThrow(/Invalid configuration/);
  });
  it("accepts a valid env", () => {
    expect(loadConfig(ok).PORT).toBe(3000);
  });
  it("rejects placeholders and plain http", () => {
    expect(() => loadConfig({ ...ok, TOKEN_SIGNING_KEY: "change-me-at-least-32-characters-long" })).toThrow();
    expect(() => loadConfig({ ...ok, OIDC_CLIENT_SECRET: "change-me" })).toThrow();
    expect(() => loadConfig({ ...ok, PUBLIC_URL: "http://a.example" })).toThrow();
    expect(loadConfig({ ...ok, PUBLIC_URL: "http://localhost:3000" })).toBeTruthy();
  });
  it("OIDC is optional, but all three settings or none (D-075)", () => {
    const { OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, ...local } = ok;
    const c = loadConfig(local);
    expect(oidcEnabled(c)).toBe(false);
    expect(c.OIDC_NAME).toBe("SSO");
    expect(oidcEnabled(loadConfig({ ...ok, OIDC_NAME: "PocketID" }))).toBe(true);
    expect(() => loadConfig({ ...local, OIDC_ISSUER })).toThrow(/set together/);
    expect(() => loadConfig({ ...local, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET })).toThrow(/set together/);
  });
  it("trusts a number of proxies or their addresses, not only all or none", () => {
    expect(loadConfig(ok).TRUST_PROXY).toBe(false);
    expect(loadConfig({ ...ok, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
    expect(loadConfig({ ...ok, TRUST_PROXY: "1" }).TRUST_PROXY).toBe(1);
    expect(loadConfig({ ...ok, TRUST_PROXY: "10.0.0.2,fd00::/8" }).TRUST_PROXY).toBe("10.0.0.2,fd00::/8");
    expect(() => loadConfig({ ...ok, TRUST_PROXY: "yes" })).toThrow();
  });
  it("SMTP needs a sender, and user with password", () => {
    expect(() => loadConfig({ ...ok, SMTP_HOST: "smtp.example" })).toThrow(/SMTP_FROM/);
    expect(() => loadConfig({ ...ok, SMTP_HOST: "smtp.example", SMTP_FROM: "remio@example", SMTP_USER: "u" })).toThrow(/SMTP_USER/);
    expect(loadConfig({ ...ok, SMTP_HOST: "smtp.example", SMTP_FROM: "remio@example" }).SMTP_PORT).toBe(587);
  });
});

describe("local account helpers", () => {
  it("normalizes email addresses", () => {
    expect(normalizeEmail("  Jana@Example.COM ")).toBe("jana@example.com");
    expect(normalizeEmail("not an email")).toBeNull();
    expect(normalizeEmail("a@b")).toBeNull();
    // nothing a mail library could read as a display name or a second recipient
    for (const bad of ['x<a@b.cz>', 'a@b.cz,c@d.cz', '"a"@b.cz', 'a@b.cz>', 'a b@c.cz', 'a@b_c.cz', 'a@-b.cz']) expect(normalizeEmail(bad)).toBeNull();
    expect(normalizeEmail("jana.novak+remio@xn--bcher-kva.example")).toBe("jana.novak+remio@xn--bcher-kva.example");
  });
  it("hashes with Argon2id and never accepts a missing hash", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h).toMatch(/^\$argon2id\$/);
    expect(await checkPassword(h, "correct horse battery")).toBe(true);
    expect(await checkPassword(h, "wrong")).toBe(false);
    expect(await checkPassword(null, "correct horse battery")).toBe(false);
  });
});
