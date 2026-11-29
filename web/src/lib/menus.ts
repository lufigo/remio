import { tick } from "svelte";
import { t } from "./i18n.svelte";
import type { ListT, Task } from "./model";
import { store, type MenuItem } from "./store.svelte";

/** Runs after the hash route (and the store's reaction to it) has settled, or at once if we are already there. */
function onList(id: string, fn: () => void) {
  if (store.view.kind === "list" && store.view.id === id) return fn();
  addEventListener("hashchange", () => void tick().then(fn), { once: true });
  store.go({ kind: "list", id });
}
const focusSoon = (sel: string, select = false) => void tick().then(() => setTimeout(() => {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel);
  el?.focus();
  if (select) el?.select();
}, 30));

export function taskMenu(x: Task): MenuItem[] {
  return [
    { label: x.completedAt ? t("ctxReopen") : t("ctxComplete"), icon: x.completedAt ? "undo" : "done", run: () => store.toggleDone(x) },
    { label: t("ctxEdit"), icon: "edit", run: () => { store.shareListId = null; store.selectedId = x.id; focusSoon(".detail .t1"); } },
    { label: t("ctxShare"), icon: "share", run: () => onList(x.listId, () => { store.selectedId = null; store.shareListId = x.listId; }) },
    "sep",
    { label: t("ctxDelete"), icon: "trash", danger: true, run: () => { if (confirm(t("confirmDeleteTask", x.title))) store.deleteTask(x); } },
  ];
}

export function listMenu(l: ListT): MenuItem[] {
  const open = store.listCounts[l.id] ?? 0;
  const owner = store.isOwner(l.id);
  return [
    { label: t("ctxEdit"), icon: "edit", run: () => onList(l.id, () => focusSoon("input.h1", true)) },
    { label: t("look"), icon: "palette", run: () => { store.styleListId = l.id; } },
    { label: t("completeAll"), icon: "checks", disabled: open === 0, run: () => { if (confirm(t("confirmCompleteAll", l.name, String(open)))) store.completeAll(l.id); } },
    { label: t("share"), icon: "share", run: () => onList(l.id, () => { store.selectedId = null; store.shareListId = l.id; }) },
    "sep",
    owner
      ? { label: t("deleteList"), icon: "trash", danger: true, run: () => { if (confirm(t("confirmDeleteList", l.name))) store.deleteList(l); } }
      : { label: t("leave"), icon: "leave", danger: true, run: () => { if (confirm(t("confirmLeave", l.name))) void store.removeMember(l.id, store.me!.id); } },
  ];
}
