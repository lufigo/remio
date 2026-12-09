/** Lower case without diacritics, one output character per input character (so indexes carry over); null when a character would change length. */
function fold(s: string): string | null {
  let out = "";
  for (const ch of s) {
    const f = ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (f.length !== ch.length) return null;
    out += f;
  }
  return out;
}
const words = (q: string) => (fold(q) ?? q.toLowerCase()).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Where each query word starts a word of `text` (prefix match, no diacritics, like the server's note search). */
function spans(text: string, q: string): [number, number][] | null {
  const f = fold(text);
  if (f === null) return null;
  const out: [number, number][] = [];
  for (const w of words(q)) {
    let found = false;
    for (let i = f.indexOf(w); i !== -1; i = f.indexOf(w, i + 1)) {
      if (!isWordChar(f[i - 1])) { out.push([i, i + w.length]); found = true; }
    }
    if (!found) return [];
  }
  return out;
}

/** True when every word of the query begins some word of the text. */
export const matches = (text: string, q: string) => { const s = spans(text, q); return s === null ? text.toLowerCase().includes(q.trim().toLowerCase()) : s.length > 0 || !words(q).length; };

/** The text cut into pieces, the ones that match the query marked. */
export function highlight(text: string, q: string): { text: string; mark: boolean }[] {
  const s = (spans(text, q) ?? []).sort((a, b) => a[0] - b[0]);
  const out: { text: string; mark: boolean }[] = [];
  let at = 0;
  for (const [a, b] of s) {
    if (b <= at) continue;
    if (a > at) out.push({ text: text.slice(at, a), mark: false });
    out.push({ text: text.slice(Math.max(a, at), b), mark: true });
    at = b;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: false });
  return out.length ? out : [{ text, mark: false }];
}
