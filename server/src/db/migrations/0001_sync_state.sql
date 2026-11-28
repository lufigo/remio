CREATE TABLE "sync_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"purged_seq" bigint DEFAULT 0 NOT NULL
);
