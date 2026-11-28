import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

describe("health", () => {
  it("ok when db answers", async () => {
    const res = await buildApp({ query: async () => ({}) } as any).inject("/health");
    expect(res.statusCode).toBe(200);
  });
  it("503 when db fails", async () => {
    const res = await buildApp({ query: async () => { throw new Error("x"); } } as any).inject("/health");
    expect(res.statusCode).toBe(503);
  });
});

describe("config", () => {
  it("fails on missing env", () => {
    expect(() => loadConfig({})).toThrow(/Invalid configuration/);
  });
  const ok = {
    DATABASE_URL: "postgres://u:p@db/x", PUBLIC_URL: "https://a.example", OIDC_ISSUER: "https://id.example",
    OIDC_CLIENT_ID: "remio", OIDC_CLIENT_SECRET: "s3cret", TOKEN_SIGNING_KEY: "k".repeat(32),
  };
  it("accepts a valid env", () => {
    expect(loadConfig(ok).PORT).toBe(3000);
  });
  it("rejects placeholders and plain http", () => {
    expect(() => loadConfig({ ...ok, TOKEN_SIGNING_KEY: "change-me-at-least-32-characters-long" })).toThrow();
    expect(() => loadConfig({ ...ok, OIDC_CLIENT_SECRET: "change-me" })).toThrow();
    expect(() => loadConfig({ ...ok, PUBLIC_URL: "http://a.example" })).toThrow();
    expect(loadConfig({ ...ok, PUBLIC_URL: "http://localhost:3000" })).toBeTruthy();
  });
});
