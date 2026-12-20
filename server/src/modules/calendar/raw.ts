import { unfold } from "../dav/ical.js";

/**
 * The original VEVENT an app sent, cleaned before it is kept. Alarms are personal (D-092) and live in `event_alarms`:
 * a member's never ride along into the owner's connected CalDAV server or anyone's export, only the owner's own stay
 * (they belong to the owner's account there). Invitations (ATTENDEE, ORGANIZER) go when `attendees` is false: a member
 * writing into someone else's CalDAV calendar must not make that server send invitations in the owner's name.
 */
export function cleanRaw(raw: string, { alarms, attendees }: { alarms: boolean; attendees: boolean }): string {
  const out: string[] = [];
  let depth = 0;
  for (const line of unfold(raw)) {
    const u = line.toUpperCase();
    if (!alarms && u.startsWith("BEGIN:VALARM")) { depth++; continue; }
    if (depth) { if (u.startsWith("END:VALARM")) depth--; continue; }
    if (!attendees && /^(ATTENDEE|ORGANIZER)[;:]/.test(u)) continue;
    out.push(line);
  }
  return out.join("\r\n");
}
