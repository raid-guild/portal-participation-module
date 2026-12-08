CREATE TABLE member_pilot_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  authorized_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  wallet_link_id uuid NOT NULL REFERENCES wallet_links(id) ON DELETE RESTRICT,
  chain_id integer NOT NULL,
  transaction_hash text NOT NULL,
  sender_address text NOT NULL,
  recipient_address text NOT NULL,
  token_address text NOT NULL,
  block_number bigint NOT NULL,
  block_hash text NOT NULL,
  transfer_log_index integer NOT NULL CHECK (transfer_log_index >= 0),
  mined_at timestamptz NOT NULL,
  accounting_period_key text NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 20000),
  reason text NOT NULL,
  evidence_sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_pilot_credits_period_check CHECK (accounting_period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT member_pilot_credits_hash_lower_check CHECK (transaction_hash = lower(transaction_hash)),
  CONSTRAINT member_pilot_credits_chain_hash_unique UNIQUE (chain_id, transaction_hash),
  CONSTRAINT member_pilot_credits_single_period_unique UNIQUE (accounting_period_key),
  CONSTRAINT member_pilot_credits_oneoff_check CHECK (
    chain_id = 100 AND accounting_period_key = '2026-12' AND amount_minor = 2000
    AND encode(sha256(convert_to(transaction_hash || ':' || lower(sender_address), 'UTF8')), 'hex')
      = 'b3ea83b919cf683bc32395f089204b71ee1e522e56008bf0744d1964df048de9'
    AND mined_at = timestamptz '2026-11-18 02:27:10+00'
    AND block_number = 49336068 AND transfer_log_index = 41
    AND lower(block_hash) = '0x0b6df42092416890f5301570895492fe5bfa1c848f24791924bcf59437bbeb95'
    AND lower(token_address) = '0xe91d153e0b41518a2ce8dd3d7944fa863463a97d'
    AND lower(recipient_address) = '0x181ebdb03cb4b54f4020622f1b0eacd67a8c63ac'
  )
);
--> statement-breakpoint
CREATE FUNCTION participation_protect_pilot_credit_hash() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  tx_hash text;
  chain integer;
BEGIN
  tx_hash := lower(NEW.transaction_hash);
  chain := NEW.chain_id;
  IF tx_hash IS NULL OR chain IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(tx_hash), chain);
  IF TG_TABLE_NAME = 'member_pilot_credits' THEN
    IF NOT EXISTS (SELECT 1 FROM wallet_links w WHERE w.id = NEW.wallet_link_id AND w.user_id = NEW.user_id
      AND w.chain_id = NEW.chain_id AND lower(w.address) = lower(NEW.sender_address)
      AND w.verified_at IS NOT NULL AND w.revoked_at IS NULL) THEN
      RAISE EXCEPTION 'Pilot sender is not the verified member wallet';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app_role_assignments r WHERE r.user_id = NEW.authorized_by_user_id
      AND r.role = 'participation_app_admin') THEN
      RAISE EXCEPTION 'Pilot credit requires an explicitly assigned Participation admin';
    END IF;
    IF EXISTS (SELECT 1 FROM payments WHERE chain_id = chain AND lower(transaction_hash) = tx_hash)
       OR EXISTS (SELECT 1 FROM payment_observations WHERE chain_id = chain AND lower(transaction_hash) = tx_hash) THEN
      RAISE EXCEPTION 'Transaction already appears in ordinary payment evidence';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM member_pilot_credits WHERE chain_id = chain AND lower(transaction_hash) = tx_hash) THEN
    RAISE EXCEPTION 'Transaction is reserved for pilot credit evidence';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER member_pilot_credits_protect_insert BEFORE INSERT ON member_pilot_credits
FOR EACH ROW EXECUTE FUNCTION participation_protect_pilot_credit_hash();
--> statement-breakpoint
CREATE TRIGGER payments_pilot_credit_protect BEFORE INSERT OR UPDATE OF chain_id, transaction_hash ON payments
FOR EACH ROW EXECUTE FUNCTION participation_protect_pilot_credit_hash();
--> statement-breakpoint
CREATE TRIGGER payment_observations_pilot_credit_protect BEFORE INSERT OR UPDATE OF chain_id, transaction_hash ON payment_observations
FOR EACH ROW EXECUTE FUNCTION participation_protect_pilot_credit_hash();
--> statement-breakpoint
CREATE FUNCTION participation_pilot_credit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Pilot credit evidence is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER member_pilot_credits_immutable BEFORE UPDATE OR DELETE ON member_pilot_credits
FOR EACH ROW EXECUTE FUNCTION participation_pilot_credit_immutable();
