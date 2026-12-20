CREATE TABLE "calendar_members" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"hlc" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_hlc" text,
	"restored_hlc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"calendar_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"position" text NOT NULL,
	"color" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"notify_changes" boolean DEFAULT false NOT NULL,
	"default_alarms" jsonb DEFAULT '{"timed":[-15],"all_day":[-900]}'::jsonb NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_notices" (
	"user_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"calendar_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	CONSTRAINT "calendar_notices_user_id_event_id_pk" PRIMARY KEY("user_id","event_id")
);
--> statement-breakpoint
CREATE TABLE "calendar_removals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"calendar_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendars" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"hlc" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_hlc" text,
	"restored_hlc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"icon" text,
	"position" text NOT NULL,
	"kind" text DEFAULT 'local' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_alarms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"hlc" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_hlc" text,
	"restored_hlc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"calendar_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"offset_min" integer,
	"at" timestamp with time zone,
	"urgent" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"hlc" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_hlc" text,
	"restored_hlc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"calendar_id" uuid NOT NULL,
	"uid" text NOT NULL,
	"series_id" uuid,
	"recurrence_id" text,
	"split_from" uuid,
	"title" text DEFAULT '' NOT NULL,
	"location" text,
	"notes" text DEFAULT '' NOT NULL,
	"url" text,
	"conference_url" text,
	"start" text NOT NULL,
	"start_tz" text,
	"end" text NOT NULL,
	"end_tz" text,
	"rrule" text,
	"rdates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"exdates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"transparency" text DEFAULT 'busy' NOT NULL,
	"color" text,
	"private" boolean DEFAULT false NOT NULL,
	"travel_min" integer,
	"created_by" uuid NOT NULL,
	"raw_ical" text,
	"import_id" uuid,
	"start_utc" timestamp with time zone NOT NULL,
	"end_utc" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ics_feeds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"calendar_id" uuid,
	"detail" text DEFAULT 'full' NOT NULL,
	"include_tasks" boolean DEFAULT false NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fetched_at" timestamp with time zone,
	CONSTRAINT "ics_feeds_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	"hlc" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_hlc" text,
	"restored_hlc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"created_by" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calendar_members" ADD CONSTRAINT "calendar_members_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."calendars"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_members" ADD CONSTRAINT "calendar_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_notices" ADD CONSTRAINT "calendar_notices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_notices" ADD CONSTRAINT "calendar_notices_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."calendars"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_removals" ADD CONSTRAINT "calendar_removals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendars" ADD CONSTRAINT "calendars_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_alarms" ADD CONSTRAINT "event_alarms_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."calendars"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_alarms" ADD CONSTRAINT "event_alarms_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_alarms" ADD CONSTRAINT "event_alarms_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."calendars"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ics_feeds" ADD CONSTRAINT "ics_feeds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ics_feeds" ADD CONSTRAINT "ics_feeds_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."calendars"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_members_seq_idx" ON "calendar_members" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "calendar_members_user_idx" ON "calendar_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_members_uniq" ON "calendar_members" USING btree ("calendar_id","user_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "calendar_notices_due_idx" ON "calendar_notices" USING btree ("due_at");--> statement-breakpoint
CREATE INDEX "calendars_seq_idx" ON "calendars" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "event_alarms_seq_idx" ON "event_alarms" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "event_alarms_event_user_idx" ON "event_alarms" USING btree ("event_id","user_id");--> statement-breakpoint
CREATE INDEX "events_seq_idx" ON "events" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "events_range_idx" ON "events" USING btree ("calendar_id","start_utc","end_utc") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "events_series_idx" ON "events" USING btree ("series_id");--> statement-breakpoint
CREATE INDEX "events_import_idx" ON "events" USING btree ("calendar_id","import_id") WHERE import_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "events_uid_uniq" ON "events" USING btree ("calendar_id","uid",coalesce("recurrence_id", '')) WHERE deleted_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "ics_feeds_calendar_uniq" ON "ics_feeds" USING btree ("calendar_id") WHERE calendar_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "ics_feeds_personal_uniq" ON "ics_feeds" USING btree ("user_id") WHERE calendar_id is null;--> statement-breakpoint
CREATE INDEX "links_seq_idx" ON "links" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "links_source_idx" ON "links" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "links_target_idx" ON "links" USING btree ("target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "links_uniq" ON "links" USING btree ("source_id","target_id","kind") WHERE deleted_at is null;