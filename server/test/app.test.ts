import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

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
});
