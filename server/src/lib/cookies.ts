export const AT_COOKIE = "remio_at";
export const RT_COOKIE = "remio_rt";
export const LOGIN_COOKIE = "remio_login";

export function parseCookies(header: string | undefined) {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** Values here are base64url tokens only; anything else would allow header injection, so refuse it. */
export function cookie(name: string, value: string, o: { maxAge: number; path: string; sameSite: "Strict" | "Lax"; secure: boolean }) {
  if (!/^[\w.-]*$/.test(value)) throw new Error("cookie value must be token-safe");
  return `${name}=${value}; Max-Age=${o.maxAge}; Path=${o.path}; HttpOnly; SameSite=${o.sameSite}${o.secure ? "; Secure" : ""}`;
}
