CREATE TABLE "dav_names" (
	"container_id" uuid NOT NULL,
	"name" text NOT NULL,
	"uid" text NOT NULL,
	"record_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dav_names_container_id_name_pk" PRIMARY KEY("container_id","name")
);
--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "app_password_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "dav_names_uid_uniq" ON "dav_names" USING btree ("container_id","uid");--> statement-breakpoint
CREATE INDEX "dav_names_record_idx" ON "dav_names" USING btree ("record_id");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_app_password_hash_unique" UNIQUE("app_password_hash");