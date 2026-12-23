CREATE TABLE "push_daily" (
	"day" date NOT NULL,
	"provider" text NOT NULL,
	"sent" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "push_daily_day_provider_pk" PRIMARY KEY("day","provider")
);
