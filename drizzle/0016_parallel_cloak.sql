DROP INDEX "member_contribution_checkouts_user_period_unique";--> statement-breakpoint
ALTER TABLE "member_contribution_checkouts" ADD COLUMN "environment" text DEFAULT 'shopify_test' NOT NULL;--> statement-breakpoint
ALTER TABLE "member_contribution_checkouts" ADD COLUMN "policy_version" text;--> statement-breakpoint
ALTER TABLE "member_contribution_checkouts" ADD COLUMN "settlement_status" text DEFAULT 'unreconciled' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "member_contribution_checkouts_user_period_environment_unique" ON "member_contribution_checkouts" USING btree ("user_id","period_key","environment");--> statement-breakpoint
ALTER TABLE "member_contribution_checkouts" ADD CONSTRAINT "member_contribution_checkouts_environment_check" CHECK ("member_contribution_checkouts"."environment" in ('shopify_test','shopify_live'));