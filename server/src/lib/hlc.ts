// HLC string: `wallMs.counter.deviceId` (SYNC.md). Ordered by (wall, counter, deviceId).
const RE = /^(\d{1,15})\.(\d{1,6})\.([A-Za-z0-9-]{1,64})$/;
export const MAX_FUTURE_MS = 5 * 60_000;

export function parseHlc(s: string) {
  const m = RE.exec(s);
  return m ? { wall: Number(m[1]), counter: Number(m[2]), device: m[3]! } : null;
}

/** Both arguments must already be valid HLCs. */
export function cmpHlc(a: string, b: string) {
  const x = parseHlc(a)!, y = parseHlc(b)!;
  return x.wall - y.wall || x.counter - y.counter || (x.device < y.device ? -1 : x.device > y.device ? 1 : 0);
}

// shortcut: stateless server clock (no hlc_state row); fine while clients only use it to align their wall time.
export const serverHlc = (now = Date.now()) => `${now}.0000.srv`;
