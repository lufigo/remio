CREATE TABLE "note_docs" (
	"note_id" uuid PRIMARY KEY NOT NULL,
	"state" "bytea" NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "note_docs" ADD CONSTRAINT "note_docs_note_id_note_nodes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."note_nodes"("id") ON DELETE cascade ON UPDATE no action;