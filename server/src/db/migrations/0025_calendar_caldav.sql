CREATE TABLE "caldav_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"url" text NOT NULL,
	"home_url" text NOT NULL,
	"cred_enc" text NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "caldav_collections" (
	"calendar_id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"url" text NOT NULL,
	"ctag" text,
	"next_sync_at" timestamp with time zone DEFAULT now() NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "caldav_objects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"calendar_id" uuid NOT NULL,
	"href" text NOT NULL,
	"uid" text NOT NULL,
	"etag" text,
	"base" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dirty_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "caldav_accounts" ADD CONSTRAINT "caldav_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caldav_collections" ADD CONSTRAINT "caldav_collections_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."calendars"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caldav_collections" ADD CONSTRAINT "caldav_collections_account_id_caldav_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."caldav_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caldav_objects" ADD CONSTRAINT "caldav_objects_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."calendars"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "caldav_accounts_user_idx" ON "caldav_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "caldav_collections_due_idx" ON "caldav_collections" USING btree ("next_sync_at");--> statement-breakpoint
CREATE INDEX "caldav_collections_account_idx" ON "caldav_collections" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "caldav_objects_href_uniq" ON "caldav_objects" USING btree ("calendar_id","href");--> statement-breakpoint
CREATE UNIQUE INDEX "caldav_objects_uid_uniq" ON "caldav_objects" USING btree ("calendar_id","uid");