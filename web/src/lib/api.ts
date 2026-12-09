export class AuthError extends Error {}
export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

let refreshing: Promise<boolean> | null = null;
const post = () =>
  fetch("/api/v1/auth/refresh", { method: "POST", credentials: "same-origin", headers: { "x-remio-csrf": "1" } }).then((r) => r.ok);
/**
 * Cookie session refresh. One at a time, across tabs too (Web Locks): they share the cookie, and a second
 * concurrent use of the rotated token would revoke the session.
 */
export const refresh = () =>
  (refreshing ??= Promise.resolve(navigator.locks ? navigator.locks.request("remio-refresh", post) : post())
    .catch(() => false).finally(() => { refreshing = null; }));

/** Raw request with the same cookie refresh as api(); for uploads and downloads. */
export async function raw(path: string, init: RequestInit, retry = true): Promise<Response> {
  const res = await fetch(`/api/v1${path}`, { ...init, credentials: "same-origin", headers: { "x-remio-csrf": "1", ...init.headers } });
  if (res.status === 401) {
    if (retry && (await refresh())) return raw(path, init, false);
    throw new AuthError();
  }
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).code ?? "error");
  return res;
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}, retry = true): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: opts.method ?? "GET", credentials: "same-origin",
    headers: { "x-remio-csrf": "1", ...(opts.body ? { "content-type": "application/json" } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) {
    if (retry && (await refresh())) return api<T>(path, opts, false);
    throw new AuthError();
  }
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).code ?? "error");
  return (res.status === 204 || res.headers?.get("content-length") === "0" ? null : await res.json()) as T; // 201 from the notes routes has no body
}
