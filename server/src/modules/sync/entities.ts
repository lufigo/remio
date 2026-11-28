import { z } from "zod";
import { completions, listMembers, lists, tags, taskTags, tasks } from "../../db/schema.js";

export type Field = { col: string; schema: z.ZodType; required?: boolean; immutable?: boolean; out?: (v: any) => any };
export type Spec = {
  table: any;
  listCol: "id" | "listId";
  fields: Record<string, Field>;
  ownerCol?: "ownerId" | "createdBy"; // set from the authenticated user on creation, never from the client
  readOnly?: boolean; // not writable via push yet
  noDelete?: boolean; // append-only
  ownerOnlyDelete?: boolean;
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
const f = (col: string, schema: z.ZodType, o: Partial<Field> = {}): Field => ({ col, schema, ...o });

export const ENTITIES: Record<string, Spec> = {
  list: {
    table: lists, listCol: "id", ownerCol: "ownerId", ownerOnlyDelete: true,
    fields: {
      name: f("name", str(200, 1), { required: true }),
      color: f("color", str(32).nullable()),
      icon: f("icon", str(64).nullable()),
      position: f("position", str(64, 1), { required: true }),
    },
  },
  list_member: {
    table: listMembers, listCol: "listId", readOnly: true, // sharing arrives in stage 4
    fields: {
      user_id: f("userId", uuid), role: f("role", str(16)), position: f("position", str(64)),
      joined_at: f("joinedAt", instant, { out: iso }),
    },
  },
  tag: {
    table: tags, listCol: "listId",
    fields: { name: f("name", str(100, 1), { required: true }), color: f("color", str(32).nullable()) },
  },
  task: {
    table: tasks, listCol: "listId", ownerCol: "createdBy",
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
    table: taskTags, listCol: "listId",
    fields: {
      task_id: f("taskId", uuid, { required: true, immutable: true }),
      tag_id: f("tagId", uuid, { required: true, immutable: true }),
    },
  },
  completion: {
    table: completions, listCol: "listId", noDelete: true,
    fields: {
      task_id: f("taskId", uuid, { required: true, immutable: true }),
      occurrence_date: f("occurrenceDate", date, { required: true, immutable: true }),
      completed_at: f("completedAt", instant, { required: true, immutable: true, out: iso }),
      completed_by: f("completedBy", uuid, { required: true, immutable: true }),
    },
  },
};

export const ENTITY_NAMES = ["list", "list_member", "tag", "task", "task_tag", "completion", "attachment"] as const;

export function toRecord(entity: string, row: any) {
  const spec = ENTITIES[entity]!;
  const fields: Record<string, { v: unknown; hlc: string }> = {};
  for (const [name, fld] of Object.entries(spec.fields)) {
    const hlc = row.hlc[name];
    if (hlc) fields[name] = { v: fld.out ? fld.out(row[fld.col]) : row[fld.col], hlc };
  }
  return { entity, id: row.id, list_id: row[spec.listCol], seq: Number(row.seq), fields, deleted: row.deletedHlc ?? null };
}
