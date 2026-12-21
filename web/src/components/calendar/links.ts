/** Links of an event: only https, and none with a user name in them (https://bank.cz@evil.example looks like the bank). */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u || !/^https:\/\//i.test(u)) return null;
  try { const x = new URL(u); return x.username || x.password ? null : u; } catch { return null; }
}
export const mapUrl = (q: string) => `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}`;
const SERVICES: [RegExp, string][] = [[/(^|\.)meet\.google\.com$/, "Google Meet"], [/(^|\.)zoom\.us$/, "Zoom"], [/(^|\.)teams\.(microsoft|live)\.com$/, "Microsoft Teams"], [/(^|\.)meet\.jit\.si$/, "Jitsi Meet"]];
/** The name of a video service from its address, or null for one remio does not know. */
export function serviceName(u: string): string | null {
  try { const host = new URL(u).hostname; return SERVICES.find(([re]) => re.test(host))?.[1] ?? null; } catch { return null; }
}
/** An address without the protocol, for showing under the name of the service. */
export const shortUrl = (u: string) => u.replace(/^https?:\/\//i, "").replace(/\/$/, "");
