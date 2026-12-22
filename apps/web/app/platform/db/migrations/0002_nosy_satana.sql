-- Adds the `ai` channel. The new set contains the old one, so every existing row
-- already satisfies it; NOT VALID then VALIDATE checks them without holding the
-- ACCESS EXCLUSIVE lock for the scan, so ingest keeps writing meanwhile.
ALTER TABLE "events" DROP CONSTRAINT "events_channel_valid";--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_channel_valid" CHECK ("events"."channel" IN ('direct', 'search', 'social', 'referral', 'campaign', 'ai')) NOT VALID;--> statement-breakpoint
ALTER TABLE "events" VALIDATE CONSTRAINT "events_channel_valid";
