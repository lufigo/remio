CREATE TABLE "note_task_links" (
	"note_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"added_by" uuid NOT NULL,
	CONSTRAINT "note_task_links_note_id_task_id_added_by_pk" PRIMARY KEY("note_id","task_id","added_by")
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "prev_refresh_token_hash" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "sign_in" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "signed_in_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "note_task_links" ADD CONSTRAINT "note_task_links_note_id_note_nodes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."note_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_task_links" ADD CONSTRAINT "note_task_links_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- references that exist already count as added by the task's author, so notes made from tasks keep showing their state
INSERT INTO "note_task_links" ("note_id", "task_id", "added_by")
SELECT r."from_note", r."target", t."created_by" FROM "note_refs" r JOIN "tasks" t ON t."id" = r."target" WHERE r."kind" = 'task'
ON CONFLICT DO NOTHING;
