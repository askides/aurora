CREATE TABLE "website_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"website_id" text NOT NULL,
	"label" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_invites_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "website_invites_role_check" CHECK ("website_invites"."role" in ('viewer', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "website_members" (
	"id" text PRIMARY KEY NOT NULL,
	"website_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_members_role_check" CHECK ("website_members"."role" in ('viewer', 'admin'))
);
--> statement-breakpoint
ALTER TABLE "website_invites" ADD CONSTRAINT "website_invites_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_members" ADD CONSTRAINT "website_members_website_id_websites_id_fk" FOREIGN KEY ("website_id") REFERENCES "public"."websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_members" ADD CONSTRAINT "website_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "website_invites_website_id_idx" ON "website_invites" USING btree ("website_id");--> statement-breakpoint
CREATE UNIQUE INDEX "website_members_website_user_idx" ON "website_members" USING btree ("website_id","user_id");--> statement-breakpoint
CREATE INDEX "website_members_user_id_idx" ON "website_members" USING btree ("user_id");