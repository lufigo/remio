import { sql } from "drizzle-orm";
import {
  bigint, customType, boolean, date, index, integer, jsonb, pgSequence, pgTable, smallint,
  primaryKey, text, time, timestamp, uniqueIndex, uuid, type AnyPgColumn,
} from "drizzle-orm/pg-core";

// Shared sync columns (DATA-MODEL.md). seq must also be re-assigned on UPDATE: done in the sync layer (stage 3).
export const changeSeq = pgSequence("change_seq");
const ts = (name: string) => timestamp(name, { withTimezone: true });
const sync = () => ({
  id: uuid("id").primaryKey(),
  seq: bigint("seq", { mode: "bigint" }).notNull().default(sql`nextval('change_seq')`),
  hlc: jsonb("hlc").$type<Record<string, string>>().notNull().default({}),
  deletedAt: ts("deleted_at"),
  deletedHlc: text("deleted_hlc"),
  restoredHlc: text("restored_hlc"), // D-042: a restore HLC above deleted_hlc brings a record back from the trash
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
const seqIdx = (t: string) => (c: { seq: any }) => [index(`${t}_seq_idx`).on(c.seq)];

// D-075: a user signs in with an OIDC identity (issuer + sub), a local password, or both. The email is unique
// across methods (stored lower-case); OIDC users get it from the `email` claim at each login.
export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  oidcIssuer: text("oidc_issuer"),
  oidcSub: text("oidc_sub"),
  email: text("email").unique(),
  emailVerifiedAt: ts("email_verified_at"),
  passwordHash: text("password_hash"), // Argon2id, PHC string
  // account-wide failed passwords in the window that started at failed_since (D-075, see auth/throttle.ts)
  failedLogins: smallint("failed_logins").notNull().default(0),
  failedSince: ts("failed_since"),
  lockedUntil: ts("locked_until"),
  displayName: text("display_name").notNull(),
  role: text("role", { enum: ["admin", "user"] }).notNull().default("user"),
  // deleted: an anonymous tombstone of a deleted account (D-069), kept because shared records point at it
  status: text("status", { enum: ["active", "blocked", "deleted"] }).notNull().default("active"),
  prefs: jsonb("prefs").notNull().default({}),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastSeenAt: ts("last_seen_at"),
}, (c) => [uniqueIndex("users_oidc_identity").on(c.oidcIssuer, c.oidcSub)]);

// One-time links (D-075): invitation, password reset, email verification. Only the sha256 of the token is stored.
export const authTokens = pgTable("auth_tokens", {
  id: uuid("id").primaryKey(),
  kind: text("kind", { enum: ["invite", "reset", "verify"] }).notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  email: text("email"), // invitation: the address it was sent to
  name: text("name"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [index("auth_tokens_user_idx").on(c.userId)]);

// Failed passwords per account and client address (D-075): one address can lock itself out, not the owner.
export const loginFailures = pgTable("login_failures", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  ip: text("ip").notNull(),
  failures: smallint("failures").notNull().default(0),
  since: ts("since").notNull().defaultNow(),
  lockedUntil: ts("locked_until"),
}, (c) => [primaryKey({ columns: [c.userId, c.ip] })]);

export const devices = pgTable("devices", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  // caldav: an app password for a calendar app (D-105); it has no tokens, only the hash of the password
  platform: text("platform", { enum: ["ios", "android", "macos", "windows", "web", "caldav"] }).notNull(),
  appVersion: text("app_version"),
  pushProvider: text("push_provider", { enum: ["apns", "fcm", "unifiedpush"] }),
  // apns, fcm: the token; unifiedpush: JSON { endpoint, p256dh, auth } (D-086)
  pushToken: text("push_token"),
  refreshTokenHash: text("refresh_token_hash"),
  // the refresh token rotated away last: only presenting exactly that one again counts as replay (theft)
  prevRefreshTokenHash: text("prev_refresh_token_hash"),
  // how and when this session was established; a first password needs a fresh OIDC sign-in (step-up)
  signIn: text("sign_in", { enum: ["oidc", "password", "link"] }),
  signedInAt: ts("signed_in_at"),
  lastSyncAt: ts("last_sync_at"),
  lastSeq: bigint("last_seq", { mode: "bigint" }),
  revokedAt: ts("revoked_at"),
  appPasswordHash: text("app_password_hash").unique(), // sha256 of an app password (D-105), only on platform caldav
});

export const lists = pgTable("lists", {
  ...sync(),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  color: text("color"),
  icon: text("icon"),
  position: text("position").notNull(),
}, seqIdx("lists"));

export const listMembers = pgTable("list_members", {
  ...sync(),
  listId: uuid("list_id").notNull().references(() => lists.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  role: text("role", { enum: ["owner", "member"] }).notNull(),
  position: text("position").notNull(),
  joinedAt: ts("joined_at").notNull().defaultNow(),
}, (c) => [
  index("list_members_seq_idx").on(c.seq),
  uniqueIndex("list_members_uniq").on(c.listId, c.userId).where(sql`deleted_at is null`),
]);

export const tags = pgTable("tags", {
  ...sync(),
  listId: uuid("list_id").notNull().references(() => lists.id),
  name: text("name").notNull(),
  color: text("color"),
}, (c) => [
  index("tags_seq_idx").on(c.seq),
  uniqueIndex("tags_uniq").on(c.listId, sql`lower(${c.name})`).where(sql`deleted_at is null`),
]);

export const tasks = pgTable("tasks", {
  ...sync(),
  listId: uuid("list_id").notNull().references(() => lists.id),
  parentId: uuid("parent_id"),
  title: text("title").notNull(),
  notes: text("notes").notNull().default(""),
  // floating time (D-009): local date and time without a zone
  remindDate: date("remind_date", { mode: "string" }),
  remindTime: time("remind_time"),
  earlyOffsetMin: integer("early_offset_min"),
  urgent: boolean("urgent").notNull().default(false),
  flagged: boolean("flagged").notNull().default(false),
  priority: smallint("priority").notNull().default(0),
  repeatRule: jsonb("repeat_rule"),
  assigneeId: uuid("assignee_id").references(() => users.id),
  position: text("position").notNull(),
  completedAt: ts("completed_at"),
  completedBy: uuid("completed_by").references(() => users.id),
  createdBy: uuid("created_by").notNull().references(() => users.id),
}, (c) => [
  index("tasks_seq_idx").on(c.seq),
  index("tasks_list_position_idx").on(c.listId, c.position).where(sql`deleted_at is null`),
  index("tasks_assignee_remind_idx").on(c.assigneeId, c.remindDate),
  index("tasks_list_completed_idx").on(c.listId, c.completedAt),
]);

export const taskTags = pgTable("task_tags", {
  ...sync(),
  taskId: uuid("task_id").notNull().references(() => tasks.id),
  tagId: uuid("tag_id").notNull().references(() => tags.id),
  listId: uuid("list_id").notNull().references(() => lists.id),
}, (c) => [
  index("task_tags_seq_idx").on(c.seq),
  uniqueIndex("task_tags_uniq").on(c.taskId, c.tagId).where(sql`deleted_at is null`),
]);

export const completions = pgTable("completions", {
  ...sync(),
  taskId: uuid("task_id").notNull().references(() => tasks.id),
  listId: uuid("list_id").notNull().references(() => lists.id),
  occurrenceDate: date("occurrence_date", { mode: "string" }).notNull(),
  completedAt: ts("completed_at").notNull(),
  completedBy: uuid("completed_by").notNull().references(() => users.id),
}, (c) => [
  index("completions_seq_idx").on(c.seq),
  uniqueIndex("completions_uniq").on(c.taskId, c.occurrenceDate),
]);

export const attachments = pgTable("attachments", {
  ...sync(),
  taskId: uuid("task_id").notNull().references(() => tasks.id),
  listId: uuid("list_id").notNull().references(() => lists.id),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  sha256: text("sha256").notNull(),
  storageKey: text("storage_key").notNull(), // server-generated only
  status: text("status", { enum: ["pending", "uploaded"] }).notNull().default("pending"),
  uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
}, seqIdx("attachments"));

// Server-only helper tables
export const syncChanges = pgTable("sync_changes", {
  changeId: uuid("change_id").primaryKey(),
  deviceId: uuid("device_id").notNull().references(() => devices.id),
  result: jsonb("result").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const listRemovals = pgTable("list_removals", {
  id: uuid("id").primaryKey(),
  listId: uuid("list_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id),
  seq: bigint("seq", { mode: "bigint" }).notNull().default(sql`nextval('change_seq')`),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const calendarRemovals = pgTable("calendar_removals", {
  id: uuid("id").primaryKey(),
  calendarId: uuid("calendar_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id),
  seq: bigint("seq", { mode: "bigint" }).notNull().default(sql`nextval('change_seq')`),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const hlcState = pgTable("hlc_state", {
  id: integer("id").primaryKey().default(1),
  hlc: text("hlc").notNull(),
});

// Highest seq whose tombstones were physically purged (cleanup job, stage 7). Pull cursors below it are expired (410).
export const syncState = pgTable("sync_state", {
  id: integer("id").primaryKey().default(1),
  purgedSeq: bigint("purged_seq", { mode: "bigint" }).notNull().default(sql`0`),
});

// Notes (D-054 to D-060). Plain REST, not part of /sync: access follows note_members, not list_members.
export const noteCollections = pgTable("note_collections", {
  id: uuid("id").primaryKey(),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  color: text("color"),
  icon: text("icon"),
  position: text("position").notNull(),
  deletedAt: ts("deleted_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const noteMembers = pgTable("note_members", {
  collectionId: uuid("collection_id").notNull().references(() => noteCollections.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  role: text("role", { enum: ["owner", "editor", "viewer"] }).notNull(),
}, (c) => [primaryKey({ columns: [c.collectionId, c.userId] }), index("note_members_user_idx").on(c.userId)]);

// a single note shared with one user outside (or inside) its collection; the effective role is the higher of this and the membership
export const noteShares = pgTable("note_shares", {
  noteId: uuid("note_id").notNull().references(() => noteNodes.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  role: text("role", { enum: ["editor", "viewer"] }).notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [primaryKey({ columns: [c.noteId, c.userId] }), index("note_shares_user_idx").on(c.userId)]);

// folders and notes in one tree; a trashed folder hides its whole subtree without touching the rows below
export const noteNodes = pgTable("note_nodes", {
  id: uuid("id").primaryKey(),
  collectionId: uuid("collection_id").notNull().references(() => noteCollections.id, { onDelete: "cascade" }),
  parentId: uuid("parent_id").references((): AnyPgColumn => noteNodes.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["folder", "note"] }).notNull(),
  title: text("title").notNull(),
  icon: text("icon"),
  color: text("color"), // folders and notes may have a color like collections (hex)
  position: text("position").notNull(),
  isTemplate: boolean("is_template").notNull().default(false), // a note that "new from template" copies (D-062)
  createdBy: uuid("created_by").notNull().references(() => users.id),
  deletedAt: ts("deleted_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (c) => [index("note_nodes_collection_idx").on(c.collectionId), index("note_nodes_parent_idx").on(c.parentId)]);

// Files of a note (images shown inline, other files as downloads). Bytes live in DATA_DIR/attachments/notes/<id>.
export const noteFiles = pgTable("note_files", {
  id: uuid("id").primaryKey(),
  noteId: uuid("note_id").notNull().references(() => noteNodes.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(), // detected from the bytes for images, never taken from the client
  kind: text("kind", { enum: ["image", "file"] }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [index("note_files_note_idx").on(c.noteId)]);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
// Yjs state of a note (the document itself) and its plain text for search; one row per note, written by the WebSocket
export const noteDocs = pgTable("note_docs", {
  noteId: uuid("note_id").primaryKey().references(() => noteNodes.id, { onDelete: "cascade" }),
  state: bytea("state").notNull(),
  text: text("text").notNull().default(""),
  props: jsonb("props").$type<Record<string, unknown>>().notNull().default({}), // values of the note's properties (D-062), a validated copy of the Yjs map
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// comments on a note (D-062): a thread is a root (parent null) with replies; the anchor is a pair of Yjs relative positions (base64)
// kept outside the document, so a reader of the note can comment without being able to edit it
export const noteComments = pgTable("note_comments", {
  id: uuid("id").primaryKey(),
  noteId: uuid("note_id").notNull().references(() => noteNodes.id, { onDelete: "cascade" }),
  parentId: uuid("parent_id").references((): AnyPgColumn => noteComments.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  quote: text("quote").notNull().default(""),
  anchor: jsonb("anchor").$type<{ from: string; to: string } | null>(),
  createdAt: ts("created_at").notNull().defaultNow(),
  resolvedAt: ts("resolved_at"),
}, (c) => [index("note_comments_note_idx").on(c.noteId, c.createdAt)]);

// snapshots of a note's document (D-062): "auto" while it is edited, "manual" by a person, "restore" the state a restore replaced
export const noteVersions = pgTable("note_versions", {
  id: uuid("id").primaryKey(),
  noteId: uuid("note_id").notNull().references(() => noteNodes.id, { onDelete: "cascade" }),
  state: bytea("state").notNull(),
  text: text("text").notNull().default(""),
  reason: text("reason", { enum: ["auto", "manual", "restore"] }).notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [index("note_versions_note_idx").on(c.noteId, c.createdAt)]);

// what a note points at (D-062), read from its document by the WebSocket store: kind "note" is a link to a note, "user" a mention, "task" a task made from a line of the note
export const noteRefs = pgTable("note_refs", {
  fromNote: uuid("from_note").notNull().references(() => noteNodes.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["note", "user", "task"] }).notNull(),
  target: uuid("target").notNull(),
}, (c) => [primaryKey({ columns: [c.fromNote, c.kind, c.target] }), index("note_refs_target_idx").on(c.kind, c.target)]);

// Who put a task reference into a note (D-058): a note shows a task's done state only for references added by a live member of the
// task's list. The references themselves (note_refs) come from the document and anyone who can edit it, so they authorize nothing.
export const noteTaskLinks = pgTable("note_task_links", {
  noteId: uuid("note_id").notNull().references(() => noteNodes.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull(),
  addedBy: uuid("added_by").notNull().references(() => users.id),
}, (c) => [primaryKey({ columns: [c.noteId, c.taskId, c.addedBy] })]);

// property definitions (D-062, D-063): the owner defines a field once and applies it to every collection of theirs (is_global) or to chosen ones;
// the values live in the note document under the definition id. A select option may carry a color (shown when `colored`).
export const PROPERTY_TYPES = ["text", "number", "date", "checkbox", "select", "multi", "url", "user", "note"] as const;
export type PropOption = { name: string; color: string | null };
export const noteProperties = pgTable("note_properties", {
  id: uuid("id").primaryKey(),
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  type: text("type", { enum: PROPERTY_TYPES }).notNull(),
  options: jsonb("options").$type<PropOption[]>().notNull().default([]),
  colored: boolean("colored").notNull().default(false),
  isGlobal: boolean("is_global").notNull().default(false),
  defaultValue: jsonb("default_value").$type<unknown>(), // preset for a new note: a value of the type, or "@today" (date) / "@author" (user)
  position: text("position").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [uniqueIndex("note_properties_name_idx").on(c.ownerId, sql`lower(${c.name})`)]);
export const notePropertyCollections = pgTable("note_property_collections", {
  propertyId: uuid("property_id").notNull().references(() => noteProperties.id, { onDelete: "cascade" }),
  collectionId: uuid("collection_id").notNull().references(() => noteCollections.id, { onDelete: "cascade" }),
}, (c) => [primaryKey({ columns: [c.propertyId, c.collectionId] }), index("note_property_collections_idx").on(c.collectionId)]);

// Public read-only links to a note or folder (D-061). Only the SHA-256 of the token is kept, so a link cannot be shown again.
export const noteLinks = pgTable("note_links", {
  id: uuid("id").primaryKey(),
  nodeId: uuid("node_id").notNull().references(() => noteNodes.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  passwordHash: text("password_hash"), // scrypt, "salt:hash" in hex
  expiresAt: ts("expires_at"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: ts("created_at").notNull().defaultNow(),
  revokedAt: ts("revoked_at"),
}, (c) => [index("note_links_node_idx").on(c.nodeId)]);

// small instance-wide switches an admin can flip at runtime
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// D-084: push token → device id on the push relay. Keyed by token, so a rotated or forgotten token simply orphans
// its row, and the relay sweep job unregisters it there.
export const relayDevices = pgTable("relay_devices", {
  provider: text("provider", { enum: ["apns", "fcm"] }).notNull(),
  token: text("token").notNull(),
  relayId: uuid("relay_id").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.provider, t.token] })]);

// Pushes handed to a provider per UTC day, for the admin overview (D-112)
export const pushDaily = pgTable("push_daily", {
  day: date("day").notNull(),
  provider: text("provider", { enum: ["apns", "fcm", "unifiedpush"] }).notNull(),
  sent: integer("sent").notNull().default(0),
  errors: integer("errors").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.provider] })]);

// ---- Calendar (D-089 to D-101): synced like lists, a calendar is the container of its events -----------

export const calendars = pgTable("calendars", {
  ...sync(),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  color: text("color"),
  icon: text("icon"),
  position: text("position").notNull(),
  // local: events live in remio; subscription and caldav come in stage 2 (D-093)
  kind: text("kind", { enum: ["local", "subscription", "caldav", "holidays"] }).notNull().default("local"),
  // public holidays generated by cal-core (D-093): the region, e.g. CZ
  holidayRegion: text("holiday_region"),
  // a subscription (D-093): the shared download of its address, how often the owner wants it, and how the last one went
  sourceId: uuid("source_id"),
  refreshMin: integer("refresh_min"),
  syncedAt: ts("synced_at"),
  syncError: text("sync_error"),
}, (c) => [index("calendars_seq_idx").on(c.seq), index("calendars_source_idx").on(c.sourceId).where(sql`source_id is not null`)]);

// One download per address, whoever subscribes to it (D-093). The address may carry a secret (a private Google or
// iCloud link), so it is stored encrypted with the key outside the database (D-100) and found by its hash.
export const calendarSources = pgTable("calendar_sources", {
  id: uuid("id").primaryKey(),
  urlHash: text("url_hash").notNull().unique(),
  urlEnc: text("url_enc").notNull(),
  etag: text("etag"),
  lastModified: text("last_modified"),
  bodyHash: text("body_hash"), // sha256 of the last body, so an unchanged file without ETag is not applied again
  fetchedAt: ts("fetched_at"),
  nextFetchAt: ts("next_fetch_at").notNull().defaultNow(),
  failures: integer("failures").notNull().default(0),
  error: text("error"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [index("calendar_sources_due_idx").on(c.nextFetchAt)]);

// CalDAV client (D-093, D-100): an account on a CalDAV server, its connected collections (each a calendar of kind
// `caldav`), and each remote object with the version last downloaded, for the three-way merge. The user name and
// password are encrypted together with the key outside the database and never leave the server.
export const caldavAccounts = pgTable("caldav_accounts", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  url: text("url").notNull(), // as the user gave it, normalised
  homeUrl: text("home_url").notNull(), // the calendar home found by discovery
  credEnc: text("cred_enc").notNull(),
  error: text("error"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (c) => [index("caldav_accounts_user_idx").on(c.userId)]);

export const caldavCollections = pgTable("caldav_collections", {
  calendarId: uuid("calendar_id").primaryKey().references(() => calendars.id),
  accountId: uuid("account_id").notNull().references(() => caldavAccounts.id),
  url: text("url").notNull(),
  ctag: text("ctag"),
  nextSyncAt: ts("next_sync_at").notNull().defaultNow(),
  failures: integer("failures").notNull().default(0),
}, (c) => [index("caldav_collections_due_idx").on(c.nextSyncAt), index("caldav_collections_account_idx").on(c.accountId)]);

export const caldavObjects = pgTable("caldav_objects", {
  id: uuid("id").primaryKey(),
  calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
  href: text("href").notNull(),
  uid: text("uid").notNull(),
  etag: text("etag"), // null: not on the server yet (or its ETag unknown)
  base: jsonb("base").notNull().default({}), // recurrence id ("" for the master) → fields as last downloaded or written
  dirtyAt: ts("dirty_at"), // a local change waits to be written out since then
  error: text("error"),
}, (c) => [
  uniqueIndex("caldav_objects_href_uniq").on(c.calendarId, c.href),
  uniqueIndex("caldav_objects_uid_uniq").on(c.calendarId, c.uid),
]);

export const calendarMembers = pgTable("calendar_members", {
  ...sync(),
  calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  // busy: only blocks of time; read; write; the owner shares, deletes and connects (D-091)
  role: text("role", { enum: ["owner", "write", "read", "busy"] }).notNull(),
  position: text("position").notNull(),
  // personal for the member: own colour, hidden in the views, default reminders (D-092)
  color: text("color"),
  hidden: boolean("hidden").notNull().default(false),
  // push about other members' changes in this calendar (D-095), off until the member turns it on
  notifyChanges: boolean("notify_changes").notNull().default(false),
  defaultAlarms: jsonb("default_alarms").$type<{ timed: number[]; all_day: number[] }>().notNull()
    .default({ timed: [-15], all_day: [-900] }),
  joinedAt: ts("joined_at").notNull().defaultNow(),
}, (c) => [
  index("calendar_members_seq_idx").on(c.seq),
  index("calendar_members_user_idx").on(c.userId),
  uniqueIndex("calendar_members_uniq").on(c.calendarId, c.userId).where(sql`deleted_at is null`),
]);

export const events = pgTable("events", {
  ...sync(),
  calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
  uid: text("uid").notNull(), // iCalendar UID, shared by a master and its overrides
  // an override (changed occurrence) points at its master and the original start it replaces (D-090)
  seriesId: uuid("series_id"),
  recurrenceId: text("recurrence_id"),
  splitFrom: uuid("split_from"), // "this and following" made a new series from this one (D-101)
  title: text("title").notNull().default(""),
  location: text("location"),
  notes: text("notes").notNull().default(""),
  url: text("url"),
  conferenceUrl: text("conference_url"),
  // local time plus IANA zone, a date for all-day events, no zone for floating (D-090, cal-core/src/time.rs)
  start: text("start").notNull(),
  startTz: text("start_tz"),
  end: text("end").notNull(),
  endTz: text("end_tz"),
  rrule: text("rrule"),
  rdates: jsonb("rdates").$type<string[]>().notNull().default([]),
  exdates: jsonb("exdates").$type<string[]>().notNull().default([]),
  status: text("status", { enum: ["confirmed", "tentative", "cancelled"] }).notNull().default("confirmed"),
  transparency: text("transparency", { enum: ["busy", "free"] }).notNull().default("busy"),
  color: text("color"),
  private: boolean("private").notNull().default(false), // CLASS:PRIVATE, others see only busy time (D-091)
  travelMin: integer("travel_min"),
  // attendees from remia (D-091): may they change the event as well, not only answer
  attendeesEdit: boolean("attendees_edit").notNull().default(false),
  // SEQUENCE of what guests got by e-mail (D-107), raised with every update they are sent; server only
  imipSequence: integer("imip_sequence").notNull().default(0),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  // the original VEVENT of an import, for a lossless export; never sent to devices (D-098)
  rawIcal: text("raw_ical"),
  // the .ics import that created the event, so the whole import can go to the trash at once (D-093); server only
  importId: uuid("import_id"),
  // computed by cal-core for range queries: first start and last end of the series, null end = endless
  startUtc: ts("start_utc").notNull(),
  endUtc: ts("end_utc"),
}, (c) => [
  index("events_seq_idx").on(c.seq),
  index("events_range_idx").on(c.calendarId, c.startUtc, c.endUtc).where(sql`deleted_at is null`),
  index("events_series_idx").on(c.seriesId),
  index("events_import_idx").on(c.calendarId, c.importId).where(sql`import_id is not null`),
  uniqueIndex("events_uid_uniq").on(c.calendarId, c.uid, sql`coalesce(${c.recurrenceId}, '')`).where(sql`deleted_at is null`),
]);

// Personal reminders (D-092): every member has their own, nobody else syncs them.
// Links between records of different modules (D-101): a task turned into an event and back (D-095), later the notes
// of a meeting. Synced on their own, outside lists and calendars: a user gets a link only while they see both ends.
export const LINK_TYPES = ["task", "event", "note"] as const;
export const LINK_KINDS = ["converted", "related", "meeting_notes"] as const;
export const links = pgTable("links", {
  ...sync(),
  sourceType: text("source_type", { enum: LINK_TYPES }).notNull(),
  sourceId: uuid("source_id").notNull(),
  targetType: text("target_type", { enum: LINK_TYPES }).notNull(),
  targetId: uuid("target_id").notNull(),
  kind: text("kind", { enum: LINK_KINDS }).notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
}, (c) => [
  index("links_seq_idx").on(c.seq),
  index("links_source_idx").on(c.sourceId),
  index("links_target_idx").on(c.targetId),
  uniqueIndex("links_uniq").on(c.sourceId, c.targetId, c.kind).where(sql`deleted_at is null`),
]);

// Pending change notices (D-095): one row per member and changed event, sent and deleted by the calendar-notices
// job. due_at is soon for an event in the next 24 hours, later otherwise, so those changes reach the member grouped.
export const calendarNotices = pgTable("calendar_notices", {
  userId: uuid("user_id").notNull().references(() => users.id),
  eventId: uuid("event_id").notNull(),
  calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
  dueAt: ts("due_at").notNull(),
}, (c) => [
  primaryKey({ columns: [c.userId, c.eventId] }),
  index("calendar_notices_due_idx").on(c.dueAt),
]);

// Secret ICS links (D-093, D-100): one per calendar, turned on by its owner, and one personal link per user with
// all their calendars. Only the sha256 of the 256-bit token is kept; a new token replaces the old one.
export const icsFeeds = pgTable("ics_feeds", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  calendarId: uuid("calendar_id").references(() => calendars.id), // null: the personal link
  detail: text("detail", { enum: ["full", "busy"] }).notNull().default("full"),
  includeTasks: boolean("include_tasks").notNull().default(false), // personal link only: tasks with a date
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
  fetchedAt: ts("fetched_at"),
}, (c) => [
  uniqueIndex("ics_feeds_calendar_uniq").on(c.calendarId).where(sql`calendar_id is not null`),
  uniqueIndex("ics_feeds_personal_uniq").on(c.userId).where(sql`calendar_id is null`),
]);

// Attendees from remio (D-091, stage 2): one event, seen by every attendee in a calendar of their choice.
// The row lives in the organizer's calendar; the attendee changes only the answer and where they see the event.
export const eventAttendees = pgTable("event_attendees", {
  ...sync(),
  calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
  eventId: uuid("event_id").notNull().references(() => events.id), // a master or a single event, never an override
  userId: uuid("user_id").notNull().references(() => users.id),
  response: text("response", { enum: ["needs_action", "accepted", "tentative", "declined"] }).notNull().default("needs_action"),
  displayCalendarId: uuid("display_calendar_id"), // one of the attendee's calendars, only for colour and hiding
  invitedBy: uuid("invited_by").notNull().references(() => users.id),
}, (c) => [
  index("event_attendees_seq_idx").on(c.seq),
  index("event_attendees_user_idx").on(c.userId),
  uniqueIndex("event_attendees_event_user_uniq").on(c.eventId, c.userId).where(sql`deleted_at is null`),
]);

// Guests by e-mail (D-107): anyone outside remio, invited with iMIP. Only the guest answers, on the public page.
export const eventGuests = pgTable("event_guests", {
  ...sync(),
  calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
  eventId: uuid("event_id").notNull().references(() => events.id), // a master or a single event, never an override
  email: text("email").notNull(), // lower case
  name: text("name"),
  response: text("response", { enum: ["needs_action", "accepted", "tentative", "declined"] }).notNull().default("needs_action"),
  invitedBy: uuid("invited_by").notNull().references(() => users.id),
}, (c) => [
  index("event_guests_seq_idx").on(c.seq),
  index("event_guests_event_idx").on(c.eventId),
  uniqueIndex("event_guests_event_email_uniq").on(c.eventId, c.email).where(sql`deleted_at is null`),
]);

// iMIP messages waiting to go out (D-107). One row per guest: a newer change replaces what has not been sent yet.
export const imipOutbox = pgTable("imip_outbox", {
  guestId: uuid("guest_id").primaryKey().references(() => eventGuests.id, { onDelete: "cascade" }),
  method: text("method", { enum: ["REQUEST", "CANCEL"] }).notNull(),
  organizerId: uuid("organizer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  dueAt: ts("due_at").notNull(), // quiet time after the last change, so a burst of edits makes one e-mail
  attempts: integer("attempts").notNull().default(0),
}, (c) => [index("imip_outbox_due_idx").on(c.dueAt)]);

// What went out, for the daily limit per organizer (D-107); rows older than a day are deleted.
export const imipSent = pgTable("imip_sent", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  organizerId: uuid("organizer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sentAt: ts("sent_at").notNull().defaultNow(),
  // the address, for the per-recipient limit; deleted with the row after a day
  recipient: text("recipient"),
}, (c) => [index("imip_sent_org_idx").on(c.organizerId, c.sentAt), index("imip_sent_recipient_idx").on(c.recipient, c.sentAt)]);

export const eventAlarms = pgTable("event_alarms", {
  ...sync(),
  calendarId: uuid("calendar_id").notNull().references(() => calendars.id),
  eventId: uuid("event_id").notNull().references(() => events.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  offsetMin: integer("offset_min"), // relative to the start, negative = before; all-day starts at local midnight
  at: ts("at"), // absolute, instead of the offset
  urgent: boolean("urgent").notNull().default(false),
}, (c) => [
  index("event_alarms_seq_idx").on(c.seq),
  index("event_alarms_event_user_idx").on(c.eventId, c.userId),
]);


// One-time links to an Apple configuration profile (D-106): the profile's app password is made when the link is used,
// so only the link's hash is kept, for ten minutes at most.
export const davProfileLinks = pgTable("dav_profile_links", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [index("dav_profile_links_user_idx").on(c.userId)]);

// CalDAV server (D-105): the name a calendar app gave an object, when it is not the default one (<uid>.ics).
// A task made by a calendar app keeps the app's UID here (tasks have no uid of their own, their id is the UID).
export const davNames = pgTable("dav_names", {
  containerId: uuid("container_id").notNull(), // a calendar or a list
  name: text("name").notNull(),
  uid: text("uid").notNull(),
  recordId: uuid("record_id"), // the task of a VTODO
  createdAt: ts("created_at").notNull().defaultNow(),
}, (c) => [
  primaryKey({ columns: [c.containerId, c.name] }),
  uniqueIndex("dav_names_uid_uniq").on(c.containerId, c.uid),
  index("dav_names_record_idx").on(c.recordId),
]);

// Free time (D-097, D-108): opt-in per user. Which calendars count, who may see the busy blocks (never titles), and
// the working hours that booking pages offer. Weekdays 1 (Monday) to 7, each with "HH:MM" ranges, in `timezone`.
export type WeekHours = Record<string, [string, string][]>;
export const availability = pgTable("availability", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  visibility: text("visibility", { enum: ["nobody", "instance"] }).notNull().default("nobody"),
  calendarIds: jsonb("calendar_ids").$type<string[]>().notNull().default([]),
  hours: jsonb("hours").$type<WeekHours>().notNull(),
  timezone: text("timezone").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// Booking pages (D-097, D-108): a meeting type with a random, replaceable code behind /b/<code>.
export type BookingQuestion = { id: string; label: string; required: boolean; long: boolean };
export const bookingTypes = pgTable("booking_types", {
  id: uuid("id").primaryKey(),
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  durationMin: integer("duration_min").notNull(),
  calendarId: uuid("calendar_id").notNull(), // where the owner's bookings land (no FK: the trash purges calendars)
  locationKind: text("location_kind", { enum: ["none", "video", "place", "phone"] }).notNull().default("none"),
  location: text("location"),
  hostsMode: text("hosts_mode", { enum: ["solo", "collective", "round_robin"] }).notNull().default("solo"),
  hours: jsonb("hours").$type<WeekHours>(), // null: the owner's working hours
  bufferMin: integer("buffer_min").notNull().default(0),
  noticeMin: integer("notice_min").notNull().default(240),
  horizonDays: integer("horizon_days").notNull().default(60),
  maxPerDay: integer("max_per_day"),
  approval: boolean("approval").notNull().default(false),
  guestChanges: boolean("guest_changes").notNull().default(true),
  changeNoticeMin: integer("change_notice_min").notNull().default(1440),
  questions: jsonb("questions").$type<BookingQuestion[]>().notNull().default([]),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  deletedAt: ts("deleted_at"),
}, (c) => [index("booking_types_owner_idx").on(c.ownerId)]);

// Other remio users who host a type; nobody hosts without consent. The owner is a host too, always accepted.
export const bookingHosts = pgTable("booking_hosts", {
  typeId: uuid("type_id").notNull().references(() => bookingTypes.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["pending", "accepted", "declined"] }).notNull().default("pending"),
  calendarId: uuid("calendar_id"), // the host's calendar for their bookings
}, (c) => [primaryKey({ columns: [c.typeId, c.userId] }), index("booking_hosts_user_idx").on(c.userId)]);

// A booking is its own record (D-108), not an event guest: it has its own states and e-mails. Its event blocks the
// time (tentative while it waits for approval); the event's own time wins when a host moves it later.
export const bookings = pgTable("bookings", {
  id: uuid("id").primaryKey(),
  typeId: uuid("type_id").notNull().references(() => bookingTypes.id, { onDelete: "cascade" }),
  hostId: uuid("host_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  eventId: uuid("event_id"), // no FK: the trash purges events after 30 days
  status: text("status", { enum: ["pending", "confirmed", "declined", "cancelled"] }).notNull(),
  startUtc: ts("start_utc").notNull(),
  endUtc: ts("end_utc").notNull(),
  guestName: text("guest_name").notNull(),
  guestEmail: text("guest_email").notNull(), // lower case
  guestTz: text("guest_tz").notNull(),
  locale: text("locale", { enum: ["cs", "en"] }).notNull().default("cs"), // of the page the guest booked on, for the e-mails
  answers: jsonb("answers").$type<{ label: string; answer: string }[]>().notNull().default([]),
  cancelledBy: text("cancelled_by", { enum: ["guest", "host"] }),
  reschedules: integer("reschedules").notNull().default(0), // by the guest, capped: each one moves the event and tells the hosts
  createdAt: ts("created_at").notNull().defaultNow(),
  decidedAt: ts("decided_at"),
}, (c) => [
  index("bookings_type_idx").on(c.typeId, c.startUtc),
  index("bookings_host_idx").on(c.hostId, c.status),
  index("bookings_event_idx").on(c.eventId),
  index("bookings_email_idx").on(c.guestEmail, c.createdAt),
]);

// E-mails to the guest of a booking, sent by the calendar-bookings job (the same daily limits as invitations).
export const bookingMails = pgTable("booking_mails", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["requested", "confirmed", "declined", "proposed", "cancelled", "rescheduled"] }).notNull(),
  dueAt: ts("due_at").notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
}, (c) => [index("booking_mails_due_idx").on(c.dueAt)]);
