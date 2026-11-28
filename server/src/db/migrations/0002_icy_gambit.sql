ALTER TABLE "attachments" ADD COLUMN "restored_hlc" text;--> statement-breakpoint
ALTER TABLE "completions" ADD COLUMN "restored_hlc" text;--> statement-breakpoint
ALTER TABLE "list_members" ADD COLUMN "restored_hlc" text;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "restored_hlc" text;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "restored_hlc" text;--> statement-breakpoint
ALTER TABLE "task_tags" ADD COLUMN "restored_hlc" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "restored_hlc" text;