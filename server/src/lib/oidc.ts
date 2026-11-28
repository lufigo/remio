import * as client from "openid-client";
import type { Config } from "../config.js";

export type Oidc = {
  exchange(a: { code: string; verifier: string; redirectUri: string }): Promise<{ sub: string; name: string }>;
};

export function createOidc(c: Config): Oidc {
  let conf: Promise<client.Configuration> | undefined;
  const discover = () =>
    (conf ??= client
      .discovery(new URL(c.OIDC_ISSUER), c.OIDC_CLIENT_ID, c.OIDC_CLIENT_SECRET)
      .catch((e) => { conf = undefined; throw e; }));

  return {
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
