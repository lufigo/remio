/**
 * Just enough XML for WebDAV multistatus answers (RFC 4918, 4791): elements with namespaces resolved to
 * `{namespace}local` names, text with the five entities, numeric references and CDATA. No DTDs, no external
 * entities, nothing that expands: a DOCTYPE is refused outright.
 */
/** An element: `{namespace}local` name, attributes by their name as written (prefixes kept), children, text. */
export type El = { name: string; attrs: Record<string, string>; children: El[]; text: string };

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, e: string) => {
  if (e[0] === "#") {
    const n = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  }
  return ENT[e] ?? m;
});

export class XmlError extends Error {}

const MAX_DEPTH = 64;

export function parseXml(src: string): El {
  let i = 0;
  const root: El = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: { el: El; ns: Map<string, string> }[] = [{ el: root, ns: new Map([["xml", "http://www.w3.org/XML/1998/namespace"]]) }];
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    const top = stack[stack.length - 1]!;
    if (lt < 0) { top.el.text += decode(src.slice(i)); break; }
    if (lt > i) top.el.text += decode(src.slice(i, lt));
    if (src.startsWith("<!--", lt)) { const e = src.indexOf("-->", lt + 4); if (e < 0) throw new XmlError("comment"); i = e + 3; continue; }
    if (src.startsWith("<![CDATA[", lt)) { const e = src.indexOf("]]>", lt + 9); if (e < 0) throw new XmlError("cdata"); top.el.text += src.slice(lt + 9, e); i = e + 3; continue; }
    if (src.startsWith("<?", lt)) { const e = src.indexOf("?>", lt + 2); if (e < 0) throw new XmlError("pi"); i = e + 2; continue; }
    if (src.startsWith("<!", lt)) throw new XmlError("doctype is not accepted");
    const gt = findTagEnd(src, lt + 1);
    const body = src.slice(lt + 1, gt);
    i = gt + 1;
    if (body.startsWith("/")) {
      if (stack.length === 1) throw new XmlError("unbalanced");
      stack.pop();
      continue;
    }
    const selfClose = body.endsWith("/");
    const inner = selfClose ? body.slice(0, -1) : body;
    const m = /^([^\s/>]+)/.exec(inner);
    if (!m) throw new XmlError("tag");
    const ns = new Map(top.ns);
    const attrs: Record<string, string> = {};
    const attrRe = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(inner.slice(m[1]!.length)))) {
      const [n, v] = [a[1]!, decode(a[3] ?? a[4] ?? "")];
      attrs[n] = v;
      if (n === "xmlns") ns.set("", v);
      else if (n.startsWith("xmlns:")) ns.set(n.slice(6), v);
    }
    const [p, local] = m[1]!.includes(":") ? m[1]!.split(":", 2) as [string, string] : ["", m[1]!];
    const el: El = { name: `{${ns.get(p) ?? ""}}${local}`, attrs, children: [], text: "" };
    top.el.children.push(el);
    if (!selfClose) {
      if (stack.length > MAX_DEPTH) throw new XmlError("too deep");
      stack.push({ el, ns });
    }
  }
  return root;
}

function findTagEnd(src: string, from: number) {
  let q: string | null = null;
  for (let j = from; j < src.length; j++) {
    const c = src[j];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === ">") return j;
  }
  throw new XmlError("unterminated tag");
}

export const DAV = "DAV:";
export const CALDAV = "urn:ietf:params:xml:ns:caldav";
export const CS = "http://calendarserver.org/ns/";
export const APPLE = "http://apple.com/ns/ical/";

/** Children with the given name, at any depth below `el` (not crossing into matches). */
export function find(el: El, name: string): El[] {
  const out: El[] = [];
  for (const c of el.children) {
    if (c.name === name) out.push(c);
    else out.push(...find(c, name));
  }
  return out;
}
export const first = (el: El | undefined, name: string) => (el ? find(el, name)[0] : undefined);
export const textOf = (el: El | undefined) => el?.text.trim() ?? "";

export type Response = { href: string; props: El | undefined; ok: boolean };

/** The `response` elements of a multistatus, each with its 200 `prop` (when there is one). */
export function multistatus(src: string): Response[] {
  const doc = parseXml(src);
  return find(doc, `{${DAV}}response`).map((r) => {
    const href = textOf(first(r, `{${DAV}}href`));
    const stats = find(r, `{${DAV}}propstat`);
    const good = stats.find((s) => /\s2\d\d\s/.test(` ${textOf(first(s, `{${DAV}}status`))} `));
    const status = textOf(r.children.find((c) => c.name === `{${DAV}}status`));
    return { href, props: good ? first(good, `{${DAV}}prop`) : undefined, ok: !!good || /\s2\d\d\s/.test(` ${status} `) };
  });
}

export const xmlEscape = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
