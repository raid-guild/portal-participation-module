ALTER TABLE "member_contribution_checkouts" ADD COLUMN "request_id" uuid;
--> statement-breakpoint
UPDATE "member_contribution_checkouts" SET "request_id" = "id" WHERE "request_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "member_contribution_checkouts" ALTER COLUMN "request_id" SET NOT NULL;
--> statement-breakpoint
DROP INDEX "member_contribution_checkouts_user_period_environment_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX "member_contribution_checkouts_user_environment_request_unique" ON "member_contribution_checkouts" ("user_id", "environment", "request_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "member_contribution_checkouts_environment_order_unique" ON "member_contribution_checkouts" ("environment", "order_id");
--> statement-breakpoint
CREATE TABLE "member_contribution_settlements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "checkout_id" uuid NOT NULL REFERENCES "member_contribution_checkouts"("id") ON DELETE restrict,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "order_id" text NOT NULL,
  "amount_minor" integer NOT NULL,
  "capture_event_sha256" text NOT NULL,
  "treasury_reference" text NOT NULL,
  "settled_at" timestamptz NOT NULL,
  "attested_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE restrict,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "member_contribution_settlements_amount_check" CHECK ("amount_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "member_contribution_settlements_checkout_unique" ON "member_contribution_settlements" ("checkout_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "member_contribution_settlements_order_unique" ON "member_contribution_settlements" ("order_id");
--> statement-breakpoint
CREATE FUNCTION participation_validate_member_settlement_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  invoice RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW.checkout_id::text), 41127);
  SELECT * INTO invoice FROM member_contribution_checkouts WHERE id = NEW.checkout_id;
  IF NOT FOUND OR invoice.environment <> 'shopify_live' OR invoice.status <> 'captured'
    OR invoice.order_id IS NULL OR invoice.captured_at IS NULL
    OR invoice.cumulative_refunded_subtotal_minor <> 0
    OR invoice.user_id <> NEW.user_id OR invoice.order_id <> NEW.order_id
    OR invoice.amount_minor <> NEW.amount_minor
    OR NEW.settled_at < invoice.captured_at OR NEW.settled_at > now()
    OR length(trim(NEW.treasury_reference)) NOT BETWEEN 1 AND 256 THEN
    RAISE EXCEPTION 'Member settlement must match an unrefunded live capture and UTC treasury evidence';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app_role_assignments WHERE user_id = NEW.attested_by_user_id AND role = 'app_admin') THEN
    RAISE EXCEPTION 'Current app-admin role required for settlement attestation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM member_contribution_events e
    WHERE e.checkout_id = NEW.checkout_id AND e.event_type = 'capture_verified'
      AND e.payload_sha256 = NEW.capture_event_sha256
      AND e.payload->>'environment' = 'shopify_live'
      AND e.payload->>'orderId' = NEW.order_id
      AND (e.payload->>'productSubtotalMinor')::integer = NEW.amount_minor) THEN
    RAISE EXCEPTION 'Matching capture-event hash required for settlement attestation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER member_contribution_settlements_validate_insert BEFORE INSERT ON "member_contribution_settlements"
  FOR EACH ROW EXECUTE FUNCTION participation_validate_member_settlement_insert();
--> statement-breakpoint
CREATE FUNCTION participation_immutable_member_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Member settlement attestations are immutable';
END $$;
--> statement-breakpoint
CREATE TRIGGER member_contribution_settlements_immutable BEFORE UPDATE OR DELETE ON "member_contribution_settlements"
  FOR EACH ROW EXECUTE FUNCTION participation_immutable_member_settlement();
--> statement-breakpoint
CREATE FUNCTION participation_block_v2_proposal_artifact() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  review_id uuid;
  frozen RECORD;
BEGIN
  IF TG_TABLE_NAME = 'issuance_proposal_artifacts' THEN
    review_id := NEW.snapshot_id;
  ELSE
    SELECT a.snapshot_id INTO review_id FROM issuance_proposal_artifacts a WHERE a.id = NEW.artifact_id;
  END IF;
  SELECT period_key, payload INTO frozen FROM issuance_review_snapshots WHERE id = review_id;
  IF NOT FOUND OR frozen.payload->>'schemaVersion' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Capped mixed-rail v2 proposal artifacts are disabled pending independent source validation';
  END IF;
  IF EXISTS (SELECT 1 FROM member_contribution_settlements cs
    WHERE to_char(cs.settled_at AT TIME ZONE 'UTC', 'YYYY-MM') = frozen.period_key) THEN
    RAISE EXCEPTION 'Legacy v1 proposal cannot ignore newly attested card settlement evidence';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER issuance_proposal_artifacts_block_v2 BEFORE INSERT ON issuance_proposal_artifacts
  FOR EACH ROW EXECUTE FUNCTION participation_block_v2_proposal_artifact();
--> statement-breakpoint
CREATE TRIGGER issuance_proposal_decisions_block_v2 BEFORE INSERT ON issuance_proposal_decisions
  FOR EACH ROW EXECUTE FUNCTION participation_block_v2_proposal_artifact();
