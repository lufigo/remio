import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";

export type PopItem = { label: string; hint?: string; icon?: string; run: () => void };

/**
 * Suggestion renderer shared by the slash menu and the emoji picker: a plain DOM list at the caret.
 * Positioned through CSSOM (the CSP forbids style attributes in markup), styled by the `.pop` rules in Editor.svelte.
 */
export function popup<T>(toItem: (x: T, props: SuggestionProps<T>) => PopItem) {
  return () => {
    let el: HTMLDivElement | null = null;
    let items: PopItem[] = [];
    let at = 0;
    const paint = () => {
      if (!el) return;
      el.replaceChildren(...items.map((it, n) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = n === at ? "on" : "";
        b.setAttribute("role", "option");
        b.append(Object.assign(document.createElement("span"), { className: "ic", textContent: it.icon ?? "" }), Object.assign(document.createElement("span"), { className: "lb", textContent: it.label }));
        if (it.hint) b.append(Object.assign(document.createElement("span"), { className: "ht", textContent: it.hint }));
        b.onmousedown = (e) => { e.preventDefault(); it.run(); }; // mousedown keeps the editor focused
        return b;
      }));
      el.children[at]?.scrollIntoView({ block: "nearest" });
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
