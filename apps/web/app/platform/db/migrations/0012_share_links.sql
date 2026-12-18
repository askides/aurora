ALTER TABLE "websites" ADD COLUMN "share_token" text;--> statement-breakpoint
-- gen_random_uuid() draws from the server's strong random source, so a link
-- made here is as hard to guess as one the app makes.
UPDATE "websites" SET "share_token" = replace(gen_random_uuid()::text, '-', '');--> statement-breakpoint
ALTER TABLE "websites" ALTER COLUMN "share_token" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "websites" ADD CONSTRAINT "websites_share_token_unique" UNIQUE("share_token");
