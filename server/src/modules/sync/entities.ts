import { z } from "zod";
import { attachments, calendarMembers, calendars, completions, eventAlarms, eventAttendees, eventGuests, events, LINK_KINDS, LINK_TYPES, links, listMembers, lists, tags, taskTags, tasks } from "../../db/schema.js";

export type Field = {
  col: string; schema: z.ZodType; required?: boolean; immutable?: boolean; serverOnly?: boolean; out?: (v: any) => any;
  writeOnly?: boolean; // accepted on push, never pulled (the original VEVENT of an import, D-098)
};
/** Modules a client asks for in pull (D-098): older clients send nothing and get only tasks. */
export type Module = "tasks" | "calendar" | "links";
export type Spec = {
  table: any;
  module: Module;
  // the record that holds the access: a list or a calendar; the container itself has listCol "id".
  // "none": a link (D-101), whose access is the two records it joins (links.ts)
  container: "list" | "calendar" | "none";
  listCol: "id" | "listId" | "calendarId";
  fields: Record<string, Field>;
  ownerCol?: "ownerId" | "createdBy" | "uploadedBy" | "userId" | "invitedBy"; // set from the authenticated user on creation, never from the client
  readOnly?: boolean; // not writable via push yet
  noDelete?: boolean; // append-only
  ownerOnlyDelete?: boolean;
  selfRow?: boolean; // a membership row: only its user may change it, and only the non-server fields
  personal?: boolean; // rows of ownerCol's user only: nobody else pulls or changes them (D-092)
};

const uuid = z.string().uuid();
const str = (max: number, min = 0) => z.string().min(min).max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v)), "invalid date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const instant = z.string().datetime({ offset: true }).transform((v) => new Date(v));
const iso = (v: Date | null) => (v ? v.toISOString() : null);
const hhmm = (v: string | null) => (v ? v.slice(0, 5) : null); // Postgres returns HH:MM:SS
// shortcut: repeat_rule format is not final (DATA-MODEL.md), only size-bounded; tighten when the format is decided.
const rule = z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 2000, "too large");
// calendar times (cal-core/src/time.rs): a date or a local date-time, the zone separately; cal-core checks the rest
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/);
const zone = z.string().regex(/^[A-Za-z0-9_+\-]+(\/[A-Za-z0-9_+\-]+){0,2}$/).max(64);
const alarmOffsets = z.array(z.number().int().min(-525600).max(525600)).max(5);
const f = (col: string, schema: z.ZodType, o: Partial<Field> = {}): Field => ({ col, schema, ...o });

export const ENTITIES: Record<string, Spec> = {
  list: {
    table: lists, module: "tasks", container: "list", listCol: "id", ownerCol: "ownerId", ownerOnlyDelete: true,
    fields: {
      name: f("name", str(200, 1), { required: true }),
      color: f("color", str(32).nullable()),
      icon: f("icon", str(64).nullable()),
      position: f("position", str(64, 1), { required: true }),
    },
  },
  list_member: {
    table: listMembers, module: "tasks", container: "list", listCol: "listId", readOnly: true, selfRow: true, // no create or delete via push
    fields: {
      // membership is managed by the members API; a member may only reorder their own row (position)
      user_id: f("userId", uuid, { serverOnly: true }), role: f("role", str(16), { serverOnly: true }),
      position: f("position", str(64, 1)),
      joined_at: f("joinedAt", instant, { serverOnly: true, out: iso }),
    },
  },
  tag: {
    table: tags, module: "tasks", container: "list", listCol: "listId",
    fields: { name: f("name", str(100, 1), { required: true }), color: f("color", str(32).nullable()) },
  },
  task: {
    table: tasks, module: "tasks", container: "list", listCol: "listId", ownerCol: "createdBy",
    fields: {
      title: f("title", str(1000, 1), { required: true }),
      notes: f("notes", str(20000)),
      remind_date: f("remindDate", date.nullable()),
      remind_time: f("remindTime", time.nullable(), { out: hhmm }),
      early_offset_min: f("earlyOffsetMin", z.number().int().min(0).max(525600).nullable()),
      urgent: f("urgent", z.boolean()),
      flagged: f("flagged", z.boolean()),
      priority: f("priority", z.number().int().min(0).max(3)),
      repeat_rule: f("repeatRule", rule.nullable()),
      assignee_id: f("assigneeId", uuid.nullable()),
      position: f("position", str(64, 1), { required: true }),
      completed_at: f("completedAt", instant.nullable(), { out: iso }),
      completed_by: f("completedBy", uuid.nullable()),
      parent_id: f("parentId", uuid.nullable()),
    },
  },
  task_tag: {
    table: taskTags, module: "tasks", container: "list", listCol: "listId",
    fields: {
      task_id: f("taskId", uuid, { required: true, immutable: true }),
      tag_id: f("tagId", uuid, { required: true, immutable: true }),
    },
  },
  attachment: {
    // metadata only; the file goes through PUT /attachments/{id}. storage_key never leaves the server.
    table: attachments, module: "tasks", container: "list", listCol: "listId", ownerCol: "uploadedBy",
    fields: {
      task_id: f("taskId", uuid, { required: true, immutable: true }),
      filename: f("filename", str(255, 1), { required: true }),
      mime: f("mime", str(127, 1), { required: true, immutable: true }),
      size_bytes: f("sizeBytes", z.number().int().min(0), { required: true, immutable: true }),
      sha256: f("sha256", z.string().regex(/^[0-9a-f]{64}$/), { required: true, immutable: true }),
      status: f("status", str(16), { serverOnly: true }),
    },
  },
  completion: {
    table: completions, module: "tasks", container: "list", listCol: "listId", noDelete: true,
    fields: {
      task_id: f("taskId", uuid, { required: true, immutable: true }),
      occurrence_date: f("occurrenceDate", date, { required: true, immutable: true }),
      completed_at: f("completedAt", instant, { required: true, immutable: true, out: iso }),
      completed_by: f("completedBy", uuid, { required: true, immutable: true }),
    },
  },
  // ---- calendar (D-089 to D-101) ----
  calendar: {
    table: calendars, module: "calendar", container: "calendar", listCol: "id", ownerCol: "ownerId", ownerOnlyDelete: true,
    fields: {
      name: f("name", str(200, 1), { required: true }),
      color: f("color", str(32).nullable()),
      icon: f("icon", str(64).nullable()),
      position: f("position", str(64, 1), { required: true }),
      kind: f("kind", str(16), { serverOnly: true }),
      // a subscription (D-093): how often it is downloaded and how the last download went; the address stays on the server
      refresh_min: f("refreshMin", z.number().int().nullable(), { serverOnly: true }),
      synced_at: f("syncedAt", instant.nullable(), { serverOnly: true, out: iso }),
      sync_error: f("syncError", str(64).nullable(), { serverOnly: true }),
      holiday_region: f("holidayRegion", str(8).nullable(), { serverOnly: true }),
    },
  },
  calendar_member: {
    table: calendarMembers, module: "calendar", container: "calendar", listCol: "calendarId", readOnly: true, selfRow: true,
    fields: {
      user_id: f("userId", uuid, { serverOnly: true }), role: f("role", str(16), { serverOnly: true }),
      position: f("position", str(64, 1)),
      color: f("color", str(32).nullable()),
      hidden: f("hidden", z.boolean()),
      notify_changes: f("notifyChanges", z.boolean()),
      default_alarms: f("defaultAlarms", z.object({ timed: alarmOffsets, all_day: alarmOffsets })),
      joined_at: f("joinedAt", instant, { serverOnly: true, out: iso }),
    },
  },
  event: {
    table: events, module: "calendar", container: "calendar", listCol: "calendarId", ownerCol: "createdBy",
    fields: {
      uid: f("uid", str(1000, 1), { required: true, immutable: true }),
      series_id: f("seriesId", uuid.nullable(), { immutable: true }),
      recurrence_id: f("recurrenceId", localTime.nullable(), { immutable: true }),
      split_from: f("splitFrom", uuid.nullable()),
      title: f("title", str(1000)),
      location: f("location", str(1000).nullable()),
      notes: f("notes", str(20000)),
      url: f("url", str(2000).nullable()),
      conference_url: f("conferenceUrl", str(2000).nullable()),
      start: f("start", localTime, { required: true }),
      start_tz: f("startTz", zone.nullable()),
      end: f("end", localTime, { required: true }),
      end_tz: f("endTz", zone.nullable()),
      rrule: f("rrule", str(1000).nullable()),
      rdates: f("rdates", z.array(localTime).max(1000)),
      exdates: f("exdates", z.array(localTime).max(1000)),
      status: f("status", z.enum(["confirmed", "tentative", "cancelled"])),
      transparency: f("transparency", z.enum(["busy", "free"])),
      color: f("color", str(32).nullable()),
      private: f("private", z.boolean()),
      travel_min: f("travelMin", z.number().int().min(0).max(1440).nullable()),
      attendees_can_edit: f("attendeesEdit", z.boolean()),
      raw_ical: f("rawIcal", str(100_000).nullable(), { writeOnly: true }),
    },
  },
  event_alarm: {
    table: eventAlarms, module: "calendar", container: "calendar", listCol: "calendarId", ownerCol: "userId", personal: true,
    fields: {
      event_id: f("eventId", uuid, { required: true, immutable: true }),
      offset_min: f("offsetMin", z.number().int().min(-525600).max(525600).nullable()),
      at: f("at", instant.nullable(), { out: iso }),
      urgent: f("urgent", z.boolean()),
    },
  },
  event_attendee: {
    table: eventAttendees, module: "calendar", container: "calendar", listCol: "calendarId", ownerCol: "invitedBy",
    fields: {
      event_id: f("eventId", uuid, { required: true, immutable: true }),
      user_id: f("userId", uuid, { required: true, immutable: true }),
      // the attendee's own answer and where they see the event; nobody else sets them
      response: f("response", z.enum(["needs_action", "accepted", "tentative", "declined"])),
      display_calendar_id: f("displayCalendarId", uuid.nullable()),
      invited_by: f("invitedBy", uuid, { serverOnly: true }),
    },
  },
  event_guest: {
    // a guest by e-mail (D-107): the organizer adds and removes them, the answer comes from the guest's page
    table: eventGuests, module: "calendar", container: "calendar", listCol: "calendarId", ownerCol: "invitedBy",
    fields: {
      event_id: f("eventId", uuid, { required: true, immutable: true }),
      email: f("email", z.string().trim().toLowerCase().max(254).email(), { required: true, immutable: true }),
      name: f("name", str(200).nullable()),
      response: f("response", z.enum(["needs_action", "accepted", "tentative", "declined"]), { serverOnly: true }),
      invited_by: f("invitedBy", uuid, { serverOnly: true }),
    },
  },
  link: {
    table: links, module: "links", container: "none", listCol: "id", ownerCol: "createdBy",
    fields: {
      source_type: f("sourceType", z.enum(LINK_TYPES), { required: true, immutable: true }),
      source_id: f("sourceId", uuid, { required: true, immutable: true }),
      target_type: f("targetType", z.enum(LINK_TYPES), { required: true, immutable: true }),
      target_id: f("targetId", uuid, { required: true, immutable: true }),
      kind: f("kind", z.enum(LINK_KINDS), { required: true, immutable: true }),
      created_by: f("createdBy", uuid, { serverOnly: true }),
    },
  },
};

export const ENTITY_NAMES = [
  "list", "list_member", "tag", "task", "task_tag", "completion", "attachment",
  "calendar", "calendar_member", "event", "event_alarm", "event_attendee", "event_guest", "link",
] as const;

// What a member with the role Busy sees of an event, and everyone but its creator and the calendar owner of a
// private one (D-091): when, not what. Such records come with busy: true and cannot be pushed back.
const BUSY_FIELDS = new Set(["uid", "series_id", "recurrence_id", "start", "start_tz", "end", "end_tz", "rrule", "rdates", "exdates", "status", "transparency"]);

export function toRecord(entity: string, row: any, o: { busy?: boolean } = {}) {
  const spec = ENTITIES[entity]!;
  const fields: Record<string, { v: unknown; hlc: string }> = {};
  for (const [name, fld] of Object.entries(spec.fields)) {
    if (fld.writeOnly || (o.busy && !BUSY_FIELDS.has(name))) continue;
    const hlc = row.hlc[name];
    if (hlc) fields[name] = { v: fld.out ? fld.out(row[fld.col]) : row[fld.col], hlc };
  }
  const container = spec.container === "calendar" ? { calendar_id: row[spec.listCol] } : { list_id: row[spec.listCol] };
  // both raw HLCs go out: the client derives "in the trash" as deleted > restored (D-042)
  return {
    entity, id: row.id, ...container, seq: Number(row.seq), fields, deleted: row.deletedHlc ?? null, restored: row.restoredHlc ?? null,
    ...(o.busy ? { busy: true } : {}),
  };
}
