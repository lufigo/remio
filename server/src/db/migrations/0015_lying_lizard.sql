CREATE TABLE "note_property_collections" (
	"property_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	CONSTRAINT "note_property_collections_property_id_collection_id_pk" PRIMARY KEY("property_id","collection_id")
);
--> statement-breakpoint
DROP INDEX "note_properties_name_idx";--> statement-breakpoint
ALTER TABLE "note_properties" ALTER COLUMN "collection_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "note_properties" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "note_properties" ADD COLUMN "colored" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "note_properties" ADD COLUMN "is_global" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "note_properties" ADD COLUMN "default_value" jsonb;--> statement-breakpoint
ALTER TABLE "note_property_collections" ADD CONSTRAINT "note_property_collections_property_id_note_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."note_properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_property_collections" ADD CONSTRAINT "note_property_collections_collection_id_note_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."note_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_property_collections_idx" ON "note_property_collections" USING btree ("collection_id");--> statement-breakpoint
ALTER TABLE "note_properties" ADD CONSTRAINT "note_properties_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- existing properties belong to the owner of their collection and stay scoped to it; options become {name, color}
UPDATE "note_properties" p SET "owner_id" = c."owner_id" FROM "note_collections" c WHERE c."id" = p."collection_id";--> statement-breakpoint
DELETE FROM "note_properties" WHERE "owner_id" IS NULL;--> statement-breakpoint
INSERT INTO "note_property_collections" ("property_id", "collection_id") SELECT "id", "collection_id" FROM "note_properties" WHERE "collection_id" IS NOT NULL;--> statement-breakpoint
UPDATE "note_properties" SET "options" = COALESCE((SELECT jsonb_agg(jsonb_build_object('name', o, 'color', NULL)) FROM jsonb_array_elements_text("options") o), '[]'::jsonb);--> statement-breakpoint
UPDATE "note_properties" p SET "name" = left(p."name", 90) || ' (' || d.n || ')' FROM (SELECT "id", row_number() OVER (PARTITION BY "owner_id", lower("name") ORDER BY "created_at", "id") AS n FROM "note_properties") d WHERE d."id" = p."id" AND d.n > 1;--> statement-breakpoint
ALTER TABLE "note_properties" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "note_properties_name_idx" ON "note_properties" USING btree ("owner_id",lower("name"));