import { marked, type Token, type Tokens } from "marked";
import * as Y from "yjs";
import type { PM } from "./text.js";

// Markdown in and out of a note (D-062). Out: from the ProseMirror JSON of docJson. In: marked's tokens, built straight into the Yjs
// tree (the server has no editor schema). Properties travel as a YAML header, wiki links as [[Title]], callouts as > [!info], like Obsidian.

// ---------------------------------------------------------------- out
export type OutCtx = {
  /** Where a note file lives in the export (relative path), by its id; null when it is not part of it. */
  filePath?: (id: string) => string | null;
};
const FILE_SRC = /^\/api\/v1\/notes\/files\/([0-9a-f-]{36})$/i;

const esc = (s: string) => s.replace(/([\\`*_[\]<>|])/g, "\\$1");
const textOf = (n: PM): string => n.text ?? (n.content ?? []).map(textOf).join("");
const href = (s: string) => s.replace(/[()\s]/g, encodeURIComponent);

function marked_(text: string, marks: NonNullable<PM["marks"]>): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  if (!m[2]) return text;
  const types = new Set(marks.map((x) => x.type));
  let out = types.has("code") ? (m[2].includes("`") ? `\`\` ${m[2]} \`\`` : `\`${m[2]}\``) : esc(m[2]);
  if (types.has("italic")) out = `*${out}*`;
  if (types.has("bold")) out = `**${out}**`;
  if (types.has("strike")) out = `~~${out}~~`;
  const link = marks.find((x) => x.type === "link");
  if (link && typeof link.attrs?.href === "string") out = `[${out}](${href(link.attrs.href)})`;
  return m[1] + out + m[3];
}

function inline(nodes: PM[], ctx: OutCtx): string {
  return nodes.map((n) => {
    switch (n.type) {
      case "text": return marked_(n.text ?? "", n.marks ?? []);
      case "hardBreak": return "  \n";
      case "noteLink": return `[[${String(n.attrs?.title ?? "").replace(/[\]|]/g, "")}]]`;
      case "mention": return `@${n.attrs?.name ?? ""}`;
      case "emoji": return `:${n.attrs?.name ?? ""}:`;
      case "taskRef": return `[ ] ${n.attrs?.title ?? ""}`;
      case "image": return image(n, ctx);
      default: return esc(textOf(n));
    }
  }).join("");
}
function image(n: PM, ctx: OutCtx) {
  const src = String(n.attrs?.src ?? ""), id = FILE_SRC.exec(src)?.[1], path = id ? ctx.filePath?.(id.toLowerCase()) ?? null : src;
  return path ? `![${esc(String(n.attrs?.alt ?? ""))}](${href(path)})` : "";
}
const prefix = (s: string, p: string) => s.split("\n").map((l) => (l ? p + l : p.trimEnd())).join("\n");

function list(n: PM, ctx: OutCtx): string {
  const ordered = n.type === "orderedList", task = n.type === "taskList";
  let i = Number(n.attrs?.start ?? 1);
  return (n.content ?? []).map((it) => {
    const marker = task ? `- [${it.attrs?.checked ? "x" : " "}] ` : ordered ? `${i++}. ` : "- ";
    const body = (it.content ?? []).map((k, at) => (at ? (/List$/.test(k.type) ? "\n" : "\n\n") : "") + block(k, ctx)).join("");
    const [first = "", ...rest] = body.split("\n");
    return marker + first + rest.map((l) => "\n" + (l ? " ".repeat(ordered ? marker.length : 2) + l : "")).join("");
  }).join("\n");
}
function table(n: PM, ctx: OutCtx): string {
  const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) => (c.content ?? []).map((b) => inline(b.content ?? [], ctx)).join("<br>").replace(/\|/g, "\\|").replace(/\n/g, " ")));
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const fmt = (r: string[]) => `| ${Array.from({ length: width }, (_, k) => r[k] ?? "").join(" | ")} |`;
  return [fmt(rows[0]!), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(fmt)].join("\n");
}
function block(n: PM, ctx: OutCtx): string {
  const kids = n.content ?? [];
  switch (n.type) {
    case "heading": return `${"#".repeat(Math.min(6, Math.max(1, Number(n.attrs?.level ?? 1))))} ${inline(kids, ctx)}`;
    case "paragraph": return inline(kids, ctx);
    case "bulletList": case "orderedList": case "taskList": return list(n, ctx);
    case "blockquote": return prefix(blocks(kids, ctx), "> ");
    case "callout": return prefix(`[!${n.attrs?.kind === "warning" ? "warning" : "info"}]\n${blocks(kids, ctx)}`, "> ");
    case "codeBlock": { const t = textOf(n), fence = "`".repeat(Math.max(3, ...[...t.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${fence}${n.attrs?.language ?? ""}\n${t}\n${fence}`; }
    case "horizontalRule": return "---";
    case "table": return table(n, ctx);
    case "image": return image(n, ctx);
    case "embed": { const u = String(n.attrs?.url ?? ""); return /^https:\/\//i.test(u) ? `[${esc(u)}](${href(u)})` : ""; }
    case "attachment": { const p = ctx.filePath?.(String(n.attrs?.id ?? "").toLowerCase()), name = String(n.attrs?.name ?? ""); return p ? `[${esc(name)}](${href(p)})` : esc(name); }
    case "details": {
      const summary = kids.find((k) => k.type === "detailsSummary"), content = kids.find((k) => k.type === "detailsContent");
      return `<details>\n<summary>${esc(textOf(summary ?? { type: "x" }))}</summary>\n\n${blocks(content?.content ?? [], ctx)}\n\n</details>`;
    }
    default: return kids.length ? blocks(kids, ctx) : esc(textOf(n));
  }
}
const blocks = (nodes: PM[], ctx: OutCtx) => nodes.map((n) => block(n, ctx)).filter((s) => s !== "").join("\n\n");

/** YAML header from property name/value pairs; strings are JSON-quoted (valid YAML), lists are block lists. */
export function frontMatter(props: { name: string; value: unknown }[]): string {
  const lines = props.filter((p) => p.value !== null && p.value !== undefined && p.value !== "").flatMap((p) => {
    const key = /^[\p{L}\p{N}_ -]+$/u.test(p.name) && !/^\s|\s$/.test(p.name) ? p.name : JSON.stringify(p.name);
    if (Array.isArray(p.value)) return p.value.length ? [`${key}:`, ...p.value.map((v) => `  - ${JSON.stringify(String(v))}`)] : [];
    return [`${key}: ${typeof p.value === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(p.value) ? JSON.stringify(p.value) : String(p.value)}`];
  });
  return lines.length ? `---\n${lines.join("\n")}\n---\n\n` : "";
}

export const toMarkdown = (doc: PM, ctx: OutCtx = {}) => blocks(doc.content ?? [], ctx) + "\n";

// ---------------------------------------------------------------- in
export type InCtx = {
  /** Id of the note this title names (a [[wiki link]]), null when there is none. */
  resolveTitle?: (title: string) => string | null;
  /** Turns a relative path in the markdown file (an image, an attachment) into a note file: null when it did not come along. */
  resolveFile?: (path: string) => { id: string; name: string; image: boolean; size: number } | null;
};

const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]!);
const withMark = (marks: PM["marks"], m: { type: string; attrs?: Record<string, unknown> }) => [...(marks ?? []), m];
const para = (content: PM[]): PM => ({ type: "paragraph", ...(content.length ? { content } : {}) });

function inlineIn(tokens: Token[], ctx: InCtx, marks: PM["marks"] = []): PM[] {
  const out: PM[] = [];
  const text = (s: string) => {
    if (!s) return;
    // [[Title]] and [[Title|alias]] become a link when the title names a note, plain text otherwise
    let last = 0;
    for (const m of s.matchAll(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g)) {
      const id = ctx.resolveTitle?.(m[1]!.trim());
      if (!id) continue;
      if (m.index! > last) out.push({ type: "text", text: s.slice(last, m.index), ...(marks.length ? { marks } : {}) });
      out.push({ type: "noteLink", attrs: { noteId: id, title: (m[2] ?? m[1]!).trim() } });
      last = m.index! + m[0].length;
    }
    if (last < s.length) out.push({ type: "text", text: s.slice(last), ...(marks.length ? { marks } : {}) });
  };
  for (const t of tokens) {
    switch (t.type) {
      case "text": case "escape": { const x = t as Tokens.Text; if (x.tokens?.length) out.push(...inlineIn(x.tokens, ctx, marks)); else text(decode(x.text)); break; }
      case "strong": out.push(...inlineIn((t as Tokens.Strong).tokens, ctx, withMark(marks, { type: "bold" }))); break;
      case "em": out.push(...inlineIn((t as Tokens.Em).tokens, ctx, withMark(marks, { type: "italic" }))); break;
      case "del": out.push(...inlineIn((t as Tokens.Del).tokens, ctx, withMark(marks, { type: "strike" }))); break;
      case "codespan": out.push({ type: "text", text: decode((t as Tokens.Codespan).text), marks: withMark(marks, { type: "code" }) }); break;
      case "link": {
        const l = t as Tokens.Link;
        // a relative link has nowhere to point in a note: the words stay, the link goes
        out.push(...inlineIn(l.tokens, ctx, /^(https?:|mailto:)/i.test(l.href) ? withMark(marks, { type: "link", attrs: { href: l.href } }) : marks));
        break;
      }
      case "image": out.push({ type: "image", attrs: { src: (t as Tokens.Image).href, alt: decode((t as Tokens.Image).text) } }); break;
      case "br": out.push({ type: "hardBreak" }); break;
      case "html": if (/^<br\s*\/?>$/i.test((t as Tokens.HTML).text)) out.push({ type: "hardBreak" }); break; // other inline html is dropped
      default: text(decode((t as { raw?: string }).raw ?? ""));
    }
  }
  return out;
}

const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Inline content split at images: images are blocks in a note. */
function paragraphs(inl: PM[], ctx: InCtx): PM[] {
  const out: PM[] = [];
  let cur: PM[] = [];
  const flush = () => { if (cur.length) out.push(para(cur)); cur = []; };
  for (const n of inl) {
    if (n.type !== "image") { cur.push(n); continue; }
    flush();
    const src = String(n.attrs?.src ?? ""), f = ctx.resolveFile?.(safeDecode(src));
    if (f?.image) out.push({ type: "image", attrs: { src: `/api/v1/notes/files/${f.id}`, alt: n.attrs?.alt ?? "" } });
    else if (f) out.push({ type: "attachment", attrs: { id: f.id, name: f.name, size: f.size } });
    else if (/^https?:\/\//i.test(src)) out.push(para([{ type: "text", text: src, marks: [{ type: "link", attrs: { href: src } }] }])); // a remote image stays a link: notes only show their own files
  }
  flush();
  return out;
}

function blocksIn(tokens: Token[], ctx: InCtx): PM[] {
  const out: PM[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case "heading": {
        const content = inlineIn((t as Tokens.Heading).tokens, ctx).filter((n) => n.type !== "image");
        out.push({ type: "heading", attrs: { level: (t as Tokens.Heading).depth }, ...(content.length ? { content } : {}) });
        break;
      }
      case "paragraph": case "text": {
        const x = t as Tokens.Paragraph;
        // a lone link to a file that came along is an attachment
        const only = x.tokens?.length === 1 && x.tokens[0]!.type === "link" ? (x.tokens[0] as Tokens.Link) : null;
        const f = only && !/^[a-z]+:/i.test(only.href) ? ctx.resolveFile?.(safeDecode(only.href)) : null;
        if (f && !f.image) out.push({ type: "attachment", attrs: { id: f.id, name: f.name, size: f.size } });
        else out.push(...paragraphs(inlineIn(x.tokens ?? [], ctx), ctx));
        break;
      }
      case "blockquote": {
        const inner = blocksIn((t as Tokens.Blockquote).tokens, ctx);
        const head = inner[0]?.type === "paragraph" ? inner[0].content?.[0] : undefined;
        const m = head?.type === "text" ? /^\[!(\w+)\][^\S\n]*\n?/.exec(head.text ?? "") : null;
        if (m && head) {
          head.text = head.text!.slice(m[0].length);
          const first = inner[0]!;
          if (!head.text) first.content = first.content!.slice(1);
          if (!first.content?.length) inner.shift();
          out.push({ type: "callout", attrs: { kind: /^(warning|caution|danger|error|bug)$/i.test(m[1]!) ? "warning" : "info" }, content: inner.length ? inner : [para([])] });
        } else out.push({ type: "blockquote", content: inner.length ? inner : [para([])] });
        break;
      }
      case "list": {
        const l = t as Tokens.List, task = l.items.some((i) => i.task);
        out.push({
          type: task ? "taskList" : l.ordered ? "orderedList" : "bulletList",
          ...(l.ordered && l.start !== "" && l.start !== 1 ? { attrs: { start: l.start } } : {}),
          content: l.items.map((i) => {
            const kids = blocksIn(i.tokens.filter((k) => k.type !== "checkbox"), ctx);
            if (kids[0]?.type !== "paragraph") kids.unshift(para([]));
            return { type: task ? "taskItem" : "listItem", ...(task ? { attrs: { checked: !!i.checked } } : {}), content: kids };
          }),
        });
        break;
      }
      case "code": { const c = t as Tokens.Code; out.push({ type: "codeBlock", attrs: { language: c.lang || null }, ...(c.text ? { content: [{ type: "text", text: c.text }] } : {}) }); break; }
      case "hr": out.push({ type: "horizontalRule" }); break;
      case "table": {
        const tb = t as Tokens.Table;
        const cell = (c: Tokens.TableCell, head: boolean): PM => ({ type: head ? "tableHeader" : "tableCell", content: [para(inlineIn(c.tokens, ctx).filter((n) => n.type !== "image"))] });
        out.push({ type: "table", content: [{ type: "tableRow", content: tb.header.map((c) => cell(c, true)) }, ...tb.rows.map((r) => ({ type: "tableRow", content: r.map((c) => cell(c, false)) }))] });
        break;
      }
      case "html": { const s = decode((t as Tokens.HTML).text.replace(/<[^>]+>/g, "")).trim(); if (s) out.push(para([{ type: "text", text: s }])); break; }
      default: break; // space, def, and anything unknown
    }
  }
  return out;
}

/** A small YAML subset: `key: value`, `key: [a, b]` and block lists; enough for what Obsidian and this export write. */
export function parseFrontMatter(src: string): { props: Record<string, unknown>; body: string } {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { props: {}, body: src };
  const scalar = (v: string): unknown => {
    v = v.trim();
    if (v === "" || v === "null" || v === "~") return null;
    if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    if (v === "true") return true;
    if (v === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  };
  const props: Record<string, unknown> = {};
  let open: string | null = null; // the key whose block list is being read
  for (const line of m[1]!.split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && open) { (props[open] as unknown[]).push(scalar(item[1]!)); continue; }
    const kv = /^([^:#\s][^:]*?):(?:[ \t]+(.*))?$/.exec(line);
    if (!kv) continue;
    const key = /^".*"$/.test(kv[1]!) ? String(scalar(kv[1]!)) : kv[1]!.trim(), v = (kv[2] ?? "").trim();
    open = v === "" ? key : null;
    props[key] = v === "" ? [] : v.startsWith("[") && v.endsWith("]") ? v.slice(1, -1).split(",").map(scalar).filter((x) => x !== null) : scalar(v);
  }
  for (const [k, v] of Object.entries(props)) if (Array.isArray(v) && !v.length) props[k] = null; // `key:` with nothing under it is empty
  return { props, body: src.slice(m[0].length) };
}

export function parseMarkdown(src: string, ctx: InCtx = {}) {
  const { props, body } = parseFrontMatter(src.replace(/^﻿/, ""));
  return { props, blocks: blocksIn(marked.lexer(body, { gfm: true }), ctx) };
}

/** Builds blocks into a Yjs fragment the way y-prosemirror lays a document out: marks are attributes of one text per run. */
export function fillFragment(frag: Y.XmlFragment, nodes: PM[]) {
  const build = (parent: Y.XmlFragment | Y.XmlElement, kids: PM[]) => {
    let text: Y.XmlText | null = null;
    for (const n of kids) {
      if (n.type === "text") {
        if (!text) { text = new Y.XmlText(); parent.insert(parent.length, [text]); }
        const attrs: Record<string, unknown> = {};
        for (const m of n.marks ?? []) attrs[m.type] = m.attrs ?? {};
        text.insert(text.length, n.text ?? "", attrs);
        continue;
      }
      text = null;
      const e = new Y.XmlElement(n.type);
      parent.insert(parent.length, [e]);
      for (const [k, v] of Object.entries(n.attrs ?? {})) if (v !== null && v !== undefined) e.setAttribute(k, v as string);
      if (n.content) build(e, n.content);
    }
  };
  build(frag, nodes);
}
