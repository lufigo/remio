ALTER TABLE "note_properties" DROP CONSTRAINT "note_properties_collection_id_note_collections_id_fk";
--> statement-breakpoint
ALTER TABLE "note_properties" DROP COLUMN "collection_id";