import type { Editor } from "@tiptap/core";
import { ApiError, AuthError, raw } from "../../lib/api";
import { t } from "../../lib/i18n.svelte";
import { MAX_UPLOAD } from "../../lib/model";
import { store } from "../../lib/store.svelte";

export type NoteFile = { id: string; name: string; kind: "image" | "file"; size: number };
export const fileUrl = (id: string, download = false) => `/api/v1/notes/files/${id}${download ? "?download" : ""}`;

/** Uploads one file to the note; says why in a toast when it fails and returns null. */
export async function uploadFile(noteId: string, file: File): Promise<NoteFile | null> {
  if (file.size === 0) { store.flash(t("errFileEmpty")); return null; }
  if (file.size > MAX_UPLOAD) { store.flash(t("errTooLarge")); return null; }
  try {
    const r = await raw(`/notes/nodes/${noteId}/files?name=${encodeURIComponent(file.name || "file")}`, { method: "POST", body: file, headers: { "content-type": "application/octet-stream" } });
    return (await r.json()) as NoteFile;
  } catch (e) {
    if (e instanceof AuthError) store.me = null;
    else store.flash(e instanceof ApiError && e.status === 413 ? t("errTooLarge") : e instanceof ApiError && e.status === 507 ? t("errStorage") : t("errGeneric"));
    return null;
  }
}

/** Uploads and inserts at `pos` (or the cursor): images inline, anything else as an attachment block. */
export async function insertFiles(editor: Editor, noteId: string, files: File[], pos?: number) {
  for (const f of files) {
    const up = await uploadFile(noteId, f);
    if (!up || editor.isDestroyed) continue;
    const node = up.kind === "image"
      ? { type: "image", attrs: { src: fileUrl(up.id), alt: up.name } }
      : { type: "attachment", attrs: { id: up.id, name: up.name, size: up.size } };
    editor.chain().focus().insertContentAt(pos ?? editor.state.selection.to, node).run();
    pos = undefined; // only the first one goes to the drop point, the rest follow the cursor
  }
}
