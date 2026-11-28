// HLC string `wallMs.counter.deviceTag`, ordered by (wall, counter, tag), same as the server (SYNC.md).
const RE = /^(\d{1,15})\.(\d{1,6})\.([A-Za-z0-9-]{1,64})$/;

export function parse(s: string) {
  const m = RE.exec(s);
  return m ? { wall: Number(m[1]), counter: Number(m[2]), tag: m[3]! } : null;
}

export function cmp(a: string, b: string) {
  const x = parse(a)!, y = parse(b)!;
  return x.wall - y.wall || x.counter - y.counter || (x.tag < y.tag ? -1 : x.tag > y.tag ? 1 : 0);
}

export class Clock {
  private wall = 0;
  private counter = 0;
  /** `tag` must be unique per tab: two tabs sharing it could produce equal HLCs for different values. */
  constructor(private tag: string, private now: () => number = Date.now) {}

  tick() {
    const t = this.now();
    if (t > this.wall) { this.wall = t; this.counter = 0; } else this.counter++;
    return `${this.wall}.${String(this.counter).padStart(4, "0")}.${this.tag}`;
  }

  /** Move forward past any HLC seen from the server, so our next change always wins over what we already saw. */
  observe(remote: string) {
    const p = parse(remote);
    if (p && (p.wall > this.wall || (p.wall === this.wall && p.counter > this.counter))) { this.wall = p.wall; this.counter = p.counter; }
  }
}
