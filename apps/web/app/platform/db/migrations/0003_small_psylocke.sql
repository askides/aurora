-- Scroll depth, written by the duration beacon. A nullable column with no
-- default is a catalog-only change; the check is added NOT VALID and validated
-- separately so the scan does not hold an exclusive lock over ingest.
ALTER TABLE "events" ADD COLUMN "scroll_depth" smallint;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_scroll_depth_range" CHECK ("events"."scroll_depth" IS NULL OR ("events"."scroll_depth" >= 0 AND "events"."scroll_depth" <= 100)) NOT VALID;--> statement-breakpoint
ALTER TABLE "events" VALIDATE CONSTRAINT "events_scroll_depth_range";
