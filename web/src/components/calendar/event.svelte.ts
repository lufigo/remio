import { findOcc, type Occ, type Response } from "../../lib/calendar";
import { isDeleted } from "../../lib/merge";
import { store, type Attendees } from "../../lib/store.svelte";

export const RESPONSES: Response[] = ["accepted", "tentative", "declined"];
export const RESP_LABEL = { needs_action: "calRespNone", accepted: "calRespYes", tentative: "calRespMaybe", declined: "calRespNo" } as const;

/** The open event, shared by the view and the editor. Call while a component initialises. */
export function selectedEvent() {
  const o = $derived(store.calSel && store.calReady ? findOcc(store.recs.event, store.calMap, store.calSel.id, store.calSel.rid, store.invitedAll) : null);
  $effect(() => { if (store.calSel && store.calReady && !o) store.calSel = null; }); // deleted, or the access is gone
  return {
    get o(): Occ | null { return o; },
    get ro() { return !o || !store.canEditOcc(o); },
    /** A member of the event's calendar, not only an invited guest. */
    get member() { return !!o && store.calMap.has(o.master.calendarId); },
    get cal() { return o ? store.calMap.get(o.master.calendarId) ?? null : null; },
  };
}

/** Attendees (D-091): names from the server, reloaded when the rows change. */
export function attendeesOf(sel: ReturnType<typeof selectedEvent>) {
  let att = $state<Attendees | null>(null);
  const sig = $derived(sel.o ? `${sel.o.master.id}:${Object.values(store.recs.event_attendee).filter((r) => r.fields.event_id?.v === sel.o!.master.id).map((r) => `${r.id}${isDeleted(r)}${r.fields.response?.v}`).join()}` : "");
  $effect(() => {
    const at = sig, cur = sel.o;
    if (!cur || cur.ev.busy || (!sel.member && !cur.invite)) { att = null; return; }
    const h = setTimeout(() => { store.attendeesOf(cur).then((r) => { if (at === sig) att = r; }, () => (att = null)); }, 150);
    return () => clearTimeout(h);
  });
  return { get value() { return att; } };
}
