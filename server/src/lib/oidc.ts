import * as client from "openid-client";
import { oidcEnabled, type Config } from "../config.js";

/** What the identity provider says about the user. `email` only when the provider vouches for it. */
export type OidcIdentity = { issuer: string; sub: string; name: string; email: string | null };

export type Oidc = {
  /** Button text and what native clients need for their own PKCE flow (D-075). */
  name: string;
  issuer: string;
  clientId: string;
  authUrl(a: { redirectUri: string; state: string; challenge: string }): Promise<string>;
  ping(): Promise<boolean>;
  exchange(a: { code: string; verifier: string; redirectUri: string }): Promise<OidcIdentity>;
};

export const OIDC_SCOPES = ["openid", "profile", "email"];

/** null when OIDC is not configured: then only local accounts exist (D-075). */
export function createOidc(c: Config): Oidc | null {
  if (!oidcEnabled(c)) return null;
  const issuer = c.OIDC_ISSUER!, clientId = c.OIDC_CLIENT_ID!, secret = c.OIDC_CLIENT_SECRET!;
  let conf: Promise<client.Configuration> | undefined;
  const discover = () =>
    (conf ??= client
      .discovery(new URL(issuer), clientId, secret)
      .catch((e) => { conf = undefined; throw e; }));

  return {
    name: c.OIDC_NAME, issuer, clientId,
    async authUrl({ redirectUri, state, challenge }) {
      return client.buildAuthorizationUrl(await discover(), {
        redirect_uri: redirectUri, scope: OIDC_SCOPES.join(" "), state,
        code_challenge: challenge, code_challenge_method: "S256",
      }).href;
    },
    async ping() {
      try {
        const r = await fetch(new URL(".well-known/openid-configuration", issuer.replace(/\/?$/, "/")), { signal: AbortSignal.timeout(3000) });
        return r.ok;
      } catch { return false; }
    },
    async exchange({ code, verifier, redirectUri }) {
      const cfg = await discover();
      const cb = new URL(redirectUri);
      cb.searchParams.set("code", code);
      cb.searchParams.set("iss", cfg.serverMetadata().issuer);
      const tokens = await client.authorizationCodeGrant(cfg, cb, { pkceCodeVerifier: verifier });
      const claims = tokens.claims();
      if (!claims) throw new Error("no id_token");
      const name = String(claims.name ?? claims.preferred_username ?? claims.sub).slice(0, 100);
      // an unverified address could be anyone's, so it never links to or blocks a local account
      const email = typeof claims.email === "string" && claims.email_verified !== false ? normalizeEmail(claims.email) : null;
      return { issuer, sub: claims.sub, name, email };
    },
  };
}

/** Lower-case and trimmed; null when it does not look like an address at all. */
export function normalizeEmail(e: string): string | null {
  const v = e.trim().toLowerCase();
  return v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}
