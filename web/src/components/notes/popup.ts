import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";

import { t } from "../../lib/i18n.svelte";

export type PopItem = { label: string; hint?: string; sub?: string; group?: string; icon?: string; run: () => void };

/**
 * Suggestion renderer shared by the slash menu and the emoji picker: a plain DOM list at the caret.
 * Positioned through CSSOM (the CSP forbids style attributes in markup), styled by the `.pop` rules in Editor.svelte.
 */
export function popup<T>(toItem: (x: T, props: SuggestionProps<T>) => PopItem, opts: { footer?: boolean } = {}) {
  return () => {
    let el: HTMLDivElement | null = null;
    let items: PopItem[] = [];
    let at = 0;
    const paint = () => {
      if (!el) return;
      const nodes: HTMLElement[] = [];
      items.forEach((it, n) => {
        if (it.group && it.group !== items[n - 1]?.group) nodes.push(Object.assign(document.createElement("div"), { className: "gh", textContent: it.group }));
        const b = document.createElement("button");
        b.type = "button";
        b.className = n === at ? "on" : "";
        b.setAttribute("role", "option");
        const tx = document.createElement("span");
        tx.className = "tx";
        tx.append(Object.assign(document.createElement("b"), { className: "lb", textContent: it.label }));
        if (it.sub) tx.append(Object.assign(document.createElement("small"), { className: "sb", textContent: it.sub }));
        b.append(Object.assign(document.createElement("span"), { className: "ic", textContent: it.icon ?? "" }), tx);
        if (it.hint) b.append(Object.assign(document.createElement("span"), { className: "ht", textContent: it.hint }));
        b.onmousedown = (e) => { e.preventDefault(); it.run(); }; // mousedown keeps the editor focused
        nodes.push(b);
      });
      if (opts.footer) nodes.push(Object.assign(document.createElement("div"), { className: "ft", textContent: `↑↓ ${t("hintSelect")}   ↵ ${t("hintInsert")}   Esc ${t("hintClose")}` }));
      const lst = Object.assign(document.createElement("div"), { className: "lst" });
      const foot = opts.footer ? nodes.pop() : undefined; // the footer stays outside the scrolling list
      lst.append(...nodes);
      el.replaceChildren(lst, ...(foot ? [foot] : []));
      el.querySelectorAll("button")[at]?.scrollIntoView({ block: "nearest" });
    };
    const place = (p: SuggestionProps<T>) => {
      const r = p.clientRect?.();
      if (!el || !r) return;
      const below = r.bottom + el.offsetHeight + 8 < innerHeight;
      el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - el.offsetHeight - 4)}px`;
    };
    const set = (p: SuggestionProps<T>) => { items = p.items.map((x) => toItem(x, p)); at = Math.min(at, Math.max(0, items.length - 1)); paint(); place(p); };
    return {
      onStart(p: SuggestionProps<T>) {
        el = document.createElement("div");
        el.className = "pop";
        el.setAttribute("role", "listbox");
        document.body.append(el);
        at = 0;
        set(p);
      },
      onUpdate: set,
      onKeyDown({ event }: SuggestionKeyDownProps) {
        if (!items.length) return false;
        if (event.key === "ArrowDown") at = (at + 1) % items.length;
        else if (event.key === "ArrowUp") at = (at - 1 + items.length) % items.length;
        else if (event.key === "Enter" || event.key === "Tab") { items[at]!.run(); return true; }
        else return false;
        paint();
        return true;
      },
      onExit() { el?.remove(); el = null; },
    };
  };
}
