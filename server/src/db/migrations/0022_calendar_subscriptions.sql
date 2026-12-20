CREATE TABLE "calendar_sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"url_hash" text NOT NULL,
	"url_enc" text NOT NULL,
	"etag" text,
	"last_modified" text,
	"body_hash" text,
	"fetched_at" timestamp with time zone,
	"next_fetch_at" timestamp with time zone DEFAULT now() NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_sources_url_hash_unique" UNIQUE("url_hash")
);
--> statement-breakpoint
ALTER TABLE "calendars" ADD COLUMN "source_id" uuid;--> statement-breakpoint
ALTER TABLE "calendars" ADD COLUMN "refresh_min" integer;--> statement-breakpoint
ALTER TABLE "calendars" ADD COLUMN "synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "calendars" ADD COLUMN "sync_error" text;--> statement-breakpoint
CREATE INDEX "calendar_sources_due_idx" ON "calendar_sources" USING btree ("next_fetch_at");--> statement-breakpoint
CREATE INDEX "calendars_source_idx" ON "calendars" USING btree ("source_id") WHERE source_id is not null;