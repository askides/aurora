ALTER TABLE "websites" ADD COLUMN "excluded_ips" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "websites" ADD COLUMN "excluded_paths" text[] DEFAULT '{}'::text[] NOT NULL;