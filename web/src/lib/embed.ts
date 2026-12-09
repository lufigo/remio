/**
 * The address a note may show in a frame, or null. https only, a real host name: no credentials, no IP literals, no single-label
 * or local names, so a note cannot aim the reader's browser at their own network. The address comes from whoever edited the note.
 */
export function embedUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2000) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || !h.includes(".") || h.startsWith("[") || /^[\d.]+$/.test(h) || /\.(local|localhost|internal|lan|home|corp|intranet)$/.test(h)) return null;
  return u.href;
}
