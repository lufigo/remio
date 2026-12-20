import { lookup as dnsLookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { z } from "zod";
import type { PushKind, PushResult } from "./index.js";
import { encrypt, vapidAuth, vapidKey } from "./webpush.js";

// UnifiedPush (D-086): the server POSTs to an endpoint URL the client chose. The client is untrusted for this, so the
// endpoint must be https on a public address (checked after DNS, and the connection goes to exactly that address),
// unless its host is listed in UNIFIEDPUSH_ALLOW_HOSTS (e.g. ntfy on the LAN).

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2001:db8::", 32]] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}

export function isPublicAddress(ip: string) {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); // IPv4-mapped IPv6 is the IPv4 address
  return mapped ? !blocked.check(mapped[1]!, "ipv4") : !blocked.check(ip, "ipv6");
}

/** Push token of a UnifiedPush device, stored as JSON in devices.push_token. */
export const upToken = z.object({
  endpoint: z.string().url().max(2048).refine((u) => new URL(u).protocol === "https:", "endpoint must be https"),
  p256dh: z.string().regex(/^[\w-]{86,88}$/),
  auth: z.string().regex(/^[\w-]{22,24}$/),
}).strict();

export type Post = (url: URL, headers: Record<string, string>, body: Buffer, lookup: LookupFunction) => Promise<number>;

/** Resolves the host once and hands the connection only an address that passed the check (no DNS rebinding). */
/** Node connects to an address written in the URL without calling `lookup`, so such a host is checked here. */
export function literalHostAllowed(hostname: string, allowHosts: string[] = []) {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return !isIP(h) || allowHosts.includes(h) || isPublicAddress(h);
}

export function safeLookup(allowHosts: string[], resolve = dnsLookup): LookupFunction {
  return (host, opts, cb) => {
    resolve(host, { all: true }).then((addrs) => {
      const ok = allowHosts.includes(host.toLowerCase()) ? addrs : addrs.filter((a) => isPublicAddress(a.address));
      if (!ok.length) return cb(Object.assign(new Error(`endpoint host ${host} is not public`), { code: "ENOTPUBLIC" }), "", 0);
      if ((opts as { all?: boolean }).all) return (cb as any)(null, ok);
      cb(null, ok[0]!.address, ok[0]!.family);
    }, (e) => cb(e, "", 0));
  };
}

const httpsPost: Post = (url, headers, body, lookup) => new Promise((resolve, reject) => {
  const req = request(url, { method: "POST", headers: { ...headers, "content-length": String(body.length) }, lookup, timeout: 10_000 }, (res) => {
    res.resume(); // redirects are not followed: a 3xx is just an error
    resolve(res.statusCode ?? 0);
  });
  req.on("timeout", () => req.destroy(new Error("timeout")));
  req.on("error", reject);
  req.end(body);
});

export function createUnifiedPush(o: { vapidPrivate: () => Promise<string>; subject: string; allowHosts: string[] }, post: Post = httpsPost) {
  const lookup = safeLookup(o.allowHosts);
  let vapid: { priv: string; key: ReturnType<typeof vapidKey> } | undefined;
  return {
    async send(token: string, kind: PushKind): Promise<PushResult> {
      let t: z.infer<typeof upToken>;
      try { t = upToken.parse(JSON.parse(token)); } catch { return "invalid"; }
      if (!literalHostAllowed(new URL(t.endpoint).hostname, o.allowHosts)) return "invalid";
      const priv = await o.vapidPrivate();
      if (vapid?.priv !== priv) vapid = { priv, key: vapidKey(priv) };
      const body = encrypt(Buffer.from(JSON.stringify(kind)), t);
      try {
        const status = await post(new URL(t.endpoint), {
          "content-type": "application/octet-stream", "content-encoding": "aes128gcm", ttl: "86400",
          urgency: kind.type === "sync" ? "normal" : "high", authorization: vapidAuth(vapid.key, t.endpoint, o.subject),
        }, body, lookup);
        if (status >= 200 && status < 300) return "ok";
        return status === 404 || status === 410 ? "invalid" : "error"; // gone: the app unregistered or changed distributor
      } catch (e) {
        return (e as { code?: string }).code === "ENOTPUBLIC" ? "invalid" : "error";
      }
    },
  };
}
