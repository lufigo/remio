CREATE TABLE "relay_devices" (
	"provider" text NOT NULL,
	"token" text NOT NULL,
	"relay_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "relay_devices_provider_token_pk" PRIMARY KEY("provider","token")
);
