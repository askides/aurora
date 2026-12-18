CREATE TABLE "daily_breakdowns" (
	"website_id" text NOT NULL,
	"dimension" text NOT NULL,
	"day" date NOT NULL,
	"value" text NOT NULL,
	"count" integer NOT NULL,
	"visitors" integer NOT NULL,
	CONSTRAINT "daily_breakdowns_website_id_dimension_day_value_pk" PRIMARY KEY("website_id","dimension","day","value")
);
--> statement-breakpoint
CREATE TABLE "daily_revenue" (
	"website_id" text NOT NULL,
	"day" date NOT NULL,
	"name" text NOT NULL,
	"currency" text NOT NULL,
	"total" numeric NOT NULL,
	CONSTRAINT "daily_revenue_website_id_day_name_currency_pk" PRIMARY KEY("website_id","day","name","currency")
);
--> statement-breakpoint
CREATE TABLE "daily_totals" (
	"website_id" text NOT NULL,
	"day" date NOT NULL,
	"pageviews" integer NOT NULL,
	"visitors" integer NOT NULL,
	"sessions" integer NOT NULL,
	"bounces" integer NOT NULL,
	"duration_sum" double precision,
	"timed_sessions" integer NOT NULL,
	"scroll_sum" bigint,
	"scrolled_views" integer NOT NULL,
	CONSTRAINT "daily_totals_website_id_day_pk" PRIMARY KEY("website_id","day")
);
--> statement-breakpoint
CREATE TABLE "quarter_views" (
	"website_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"views" integer NOT NULL,
	CONSTRAINT "quarter_views_website_id_at_pk" PRIMARY KEY("website_id","at")
);
--> statement-breakpoint
CREATE TABLE "rollup_progress" (
	"website_id" text PRIMARY KEY NOT NULL,
	"rolled_until" date NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_breakdowns" ADD CONSTRAINT "daily_breakdowns_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_revenue" ADD CONSTRAINT "daily_revenue_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_totals" ADD CONSTRAINT "daily_totals_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarter_views" ADD CONSTRAINT "quarter_views_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rollup_progress" ADD CONSTRAINT "rollup_progress_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;