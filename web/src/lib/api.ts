export class AuthError extends Error {}
export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

let refreshing: Promise<boolean> | null = null;
/** Cookie session refresh. One at a time: a second concurrent use of the rotated token would revoke the session. */
export const refresh = () =>
  (refreshing ??= fetch("/api/v1/auth/refresh", { method: "POST", credentials: "same-origin", headers: { "x-remio-csrf": "1" } })
    .then((r) => r.ok).catch(() => false).finally(() => { refreshing = null; }));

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
  return (res.status === 204 ? null : await res.json()) as T;
}
