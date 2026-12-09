CREATE TABLE "note_refs" (
	"from_note" uuid NOT NULL,
	"kind" text NOT NULL,
	"target" uuid NOT NULL,
	CONSTRAINT "note_refs_from_note_kind_target_pk" PRIMARY KEY("from_note","kind","target")
);
--> statement-breakpoint
ALTER TABLE "note_refs" ADD CONSTRAINT "note_refs_from_note_note_nodes_id_fk" FOREIGN KEY ("from_note") REFERENCES "public"."note_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_refs_target_idx" ON "note_refs" USING btree ("kind","target");