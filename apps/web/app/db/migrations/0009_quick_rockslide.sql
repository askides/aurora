CREATE TABLE "email_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"website_id" text NOT NULL,
	"user_id" text NOT NULL,
	"frequency" text NOT NULL,
	"last_sent_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_reports_frequency_check" CHECK ("email_reports"."frequency" in ('weekly', 'monthly'))
);
--> statement-breakpoint
CREATE TABLE "traffic_alerts" (
	"id" text PRIMARY KEY NOT NULL,
	"website_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"threshold" integer NOT NULL,
	"last_sent_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "traffic_alerts_kind_check" CHECK ("traffic_alerts"."kind" in ('spike', 'drop')),
	CONSTRAINT "traffic_alerts_threshold_check" CHECK ("traffic_alerts"."threshold" > 0)
);
--> statement-breakpoint
ALTER TABLE "email_reports" ADD CONSTRAINT "email_reports_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_reports" ADD CONSTRAINT "email_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "traffic_alerts" ADD CONSTRAINT "traffic_alerts_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "traffic_alerts" ADD CONSTRAINT "traffic_alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_reports_website_user_frequency_idx" ON "email_reports" USING btree ("website_id","user_id","frequency");--> statement-breakpoint
CREATE INDEX "email_reports_user_id_idx" ON "email_reports" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "traffic_alerts_website_user_kind_idx" ON "traffic_alerts" USING btree ("website_id","user_id","kind");--> statement-breakpoint
CREATE INDEX "traffic_alerts_user_id_idx" ON "traffic_alerts" USING btree ("user_id");