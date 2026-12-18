CREATE TABLE "imported_days" (
	"import_id" text NOT NULL,
	"website_id" text NOT NULL,
	"date" date NOT NULL,
	"visitors" integer NOT NULL,
	"pageviews" integer NOT NULL,
	"sessions" integer NOT NULL,
	"bounces" integer NOT NULL,
	"duration" double precision
);
--> statement-breakpoint
CREATE TABLE "imported_rows" (
	"import_id" text NOT NULL,
	"website_id" text NOT NULL,
	"date" date NOT NULL,
	"kind" text NOT NULL,
	"element" text NOT NULL,
	"count" integer NOT NULL,
	"visitors" integer NOT NULL,
	CONSTRAINT "imported_rows_kind_check" CHECK ("imported_rows"."kind" in ('page', 'source'))
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" text PRIMARY KEY NOT NULL,
	"website_id" text NOT NULL,
	"source" text NOT NULL,
	"label" text NOT NULL,
	"first_date" date NOT NULL,
	"last_date" date NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "imports_source_check" CHECK ("imports"."source" in ('csv', 'ga4'))
);
--> statement-breakpoint
ALTER TABLE "imported_days" ADD CONSTRAINT "imported_days_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imported_rows" ADD CONSTRAINT "imported_rows_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "imported_days_website_date_idx" ON "imported_days" USING btree ("website_id","date");--> statement-breakpoint
CREATE INDEX "imported_days_import_id_idx" ON "imported_days" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "imported_rows_website_kind_date_idx" ON "imported_rows" USING btree ("website_id","kind","date");--> statement-breakpoint
CREATE INDEX "imported_rows_import_id_idx" ON "imported_rows" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "imports_website_id_idx" ON "imports" USING btree ("website_id");