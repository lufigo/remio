ALTER TABLE "imip_sent" ADD COLUMN "recipient" text;--> statement-breakpoint
CREATE INDEX "imip_sent_recipient_idx" ON "imip_sent" USING btree ("recipient","sent_at");