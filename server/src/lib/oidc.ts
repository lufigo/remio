import * as client from "openid-client";
import type { Config } from "../config.js";

export type Oidc = {
  authUrl(a: { redirectUri: string; state: string; challenge: string }): Promise<string>;
  ping(): Promise<boolean>;
  exchange(a: { code: string; verifier: string; redirectUri: string }): Promise<{ sub: string; name: string }>;
};

export function createOidc(c: Config): Oidc {
  let conf: Promise<client.Configuration> | undefined;
  const discover = () =>
    (conf ??= client
      .discovery(new URL(c.OIDC_ISSUER), c.OIDC_CLIENT_ID, c.OIDC_CLIENT_SECRET)
      .catch((e) => { conf = undefined; throw e; }));

  return {
    async authUrl({ redirectUri, state, challenge }) {
      return client.buildAuthorizationUrl(await discover(), {
        redirect_uri: redirectUri, scope: "openid profile", state,
        code_challenge: challenge, code_challenge_method: "S256",
      }).href;
    },
    async ping() {
      try {
        const r = await fetch(new URL(".well-known/openid-configuration", c.OIDC_ISSUER.replace(/\/?$/, "/")), { signal: AbortSignal.timeout(3000) });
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
      return { sub: claims.sub, name };
    },
  };
}
