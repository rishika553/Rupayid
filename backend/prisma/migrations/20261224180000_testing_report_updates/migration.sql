-- Accounts that already exist keep their current limits; the column default covers everyone who joins later.
ALTER TABLE "users" ADD COLUMN "legacy_funds_rule" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "users" ALTER COLUMN "legacy_funds_rule" SET DEFAULT false;

ALTER TABLE "kyc_details"
  ADD COLUMN "pan_encrypted" TEXT,
  ADD COLUMN "aadhaar_encrypted" TEXT,
  ADD COLUMN "account_number_encrypted" TEXT,
  ADD COLUMN "bank_verified_at" TIMESTAMP(3),
  ADD COLUMN "bank_verified_by_id" TEXT,
  ADD COLUMN "bank_verification_method" TEXT,
  ADD COLUMN "bank_verification_reference" TEXT;

ALTER TABLE "loan_disbursements"
  ADD COLUMN "failed_at" TIMESTAMP(3),
  ADD COLUMN "beneficiary_name" TEXT,
  ADD COLUMN "beneficiary_account_encrypted" TEXT;

CREATE TABLE "device_tokens" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "token_hash" TEXT NOT NULL,
  "token_encrypted" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "device_tokens_token_hash_key" ON "device_tokens"("token_hash");
CREATE INDEX "device_tokens_user_id_idx" ON "device_tokens"("user_id");
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
