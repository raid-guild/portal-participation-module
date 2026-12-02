CREATE TABLE "member_contribution_leaderboard_opt_ins" (
	"user_id" uuid NOT NULL,
	"period_key" text NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_contribution_leaderboard_opt_ins_period_check" CHECK ("member_contribution_leaderboard_opt_ins"."period_key" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "member_contribution_leaderboard_opt_ins_name_check" CHECK (length(trim("member_contribution_leaderboard_opt_ins"."display_name")) between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "member_contribution_leaderboard_opt_ins" ADD CONSTRAINT "member_contribution_leaderboard_opt_ins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "member_contribution_leaderboard_opt_ins_user_period_unique" ON "member_contribution_leaderboard_opt_ins" USING btree ("user_id","period_key");--> statement-breakpoint
CREATE INDEX "member_contribution_leaderboard_opt_ins_period_idx" ON "member_contribution_leaderboard_opt_ins" USING btree ("period_key");