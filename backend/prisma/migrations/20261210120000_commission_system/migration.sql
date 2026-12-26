-- CreateEnum
CREATE TYPE "CommissionPolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "CommissionMethod" AS ENUM ('REFERRAL_COUNT', 'INTEREST_INCOME', 'COMBINED');

-- CreateEnum
CREATE TYPE "CommissionCombineFormula" AS ENUM ('MULTIPLY', 'MAX', 'MIN', 'ADD');

-- CreateEnum
CREATE TYPE "CommissionCountWindow" AS ENUM ('LIFETIME', 'MONTHLY', 'ROLLING_90D', 'ROLLING_365D');

-- CreateEnum
CREATE TYPE "CommissionEntryStatus" AS ENUM ('ACCRUED', 'APPROVED', 'ON_HOLD', 'PAID', 'REVERSED', 'FAILED');

-- CreateEnum
CREATE TYPE "CommissionPayoutStatus" AS ENUM ('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MembershipPhase" AS ENUM ('PHASE_1', 'PHASE_2');

-- CreateEnum
CREATE TYPE "MembershipEnrollmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MembershipRewardType" AS ENUM ('FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "MembershipRewardStatus" AS ENUM ('PENDING', 'APPROVED', 'ON_HOLD', 'PAID', 'REVERSED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditLogActionType" ADD VALUE 'COMMISSION_POLICY_PUBLISHED';
ALTER TYPE "AuditLogActionType" ADD VALUE 'COMMISSION_ACCRUED';
ALTER TYPE "AuditLogActionType" ADD VALUE 'COMMISSION_APPROVED';
ALTER TYPE "AuditLogActionType" ADD VALUE 'COMMISSION_HELD';
ALTER TYPE "AuditLogActionType" ADD VALUE 'COMMISSION_PAID';
ALTER TYPE "AuditLogActionType" ADD VALUE 'COMMISSION_REVERSED';
ALTER TYPE "AuditLogActionType" ADD VALUE 'MEMBERSHIP_ENROLLMENT_APPROVED';
ALTER TYPE "AuditLogActionType" ADD VALUE 'MEMBERSHIP_ENROLLMENT_REJECTED';
ALTER TYPE "AuditLogActionType" ADD VALUE 'MEMBERSHIP_REWARD_GENERATED';
ALTER TYPE "AuditLogActionType" ADD VALUE 'MEMBERSHIP_REWARD_PAID';
ALTER TYPE "AuditLogActionType" ADD VALUE 'MEMBERSHIP_PHASE_TRANSITION';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerCategory" ADD VALUE 'COMMISSION_PAYABLE';
ALTER TYPE "LedgerCategory" ADD VALUE 'MEMBERSHIP_REWARD_PAYABLE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentType" ADD VALUE 'MEMBERSHIP_FEE';
ALTER TYPE "PaymentType" ADD VALUE 'COMMISSION_PAYOUT';

-- AlterTable
ALTER TABLE "eligibility_evaluations" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "eligibility_rule_versions" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "referrals" ADD COLUMN     "enrollment_payment_id" TEXT,
ADD COLUMN     "enrollment_phase" "MembershipPhase";

-- CreateTable
CREATE TABLE "commission_policies" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "CommissionPolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "method" "CommissionMethod" NOT NULL DEFAULT 'REFERRAL_COUNT',
    "combine_formula" "CommissionCombineFormula" NOT NULL DEFAULT 'MULTIPLY',
    "count_window" "CommissionCountWindow" NOT NULL DEFAULT 'LIFETIME',
    "effective_from" TIMESTAMP(3),
    "effective_to" TIMESTAMP(3),
    "published_by_id" TEXT,
    "published_at" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_referral_slabs" (
    "id" TEXT NOT NULL,
    "policy_id" TEXT NOT NULL,
    "min_count" INTEGER NOT NULL,
    "max_count" INTEGER,
    "percent_bps" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_referral_slabs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_income_slabs" (
    "id" TEXT NOT NULL,
    "policy_id" TEXT NOT NULL,
    "min_amount" DECIMAL(14,2) NOT NULL,
    "max_amount" DECIMAL(14,2),
    "percent_bps" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_income_slabs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_policy_history" (
    "id" TEXT NOT NULL,
    "policy_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "published_by_id" TEXT,
    "published_at" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_policy_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_phases" (
    "id" TEXT NOT NULL,
    "phase" "MembershipPhase" NOT NULL,
    "threshold_customers" INTEGER,
    "activated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_at" TIMESTAMP(3),
    "activated_by_id" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_phases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_enrollments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "phase" "MembershipPhase" NOT NULL,
    "phase1_sequence" INTEGER,
    "enrollment_fee" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payment_id" TEXT,
    "verification_status" "MembershipEnrollmentStatus" NOT NULL DEFAULT 'PENDING',
    "approved_by_id" TEXT,
    "approved_at" TIMESTAMP(3),
    "rejected_reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_reward_policies" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "CommissionPolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "reward_type" "MembershipRewardType" NOT NULL DEFAULT 'FIXED',
    "reward_amount" DECIMAL(14,2),
    "reward_percent_bps" INTEGER,
    "eligibility_rules_json" JSONB,
    "effective_from" TIMESTAMP(3),
    "effective_to" TIMESTAMP(3),
    "published_by_id" TEXT,
    "published_at" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_reward_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_entries" (
    "id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "referrer_id" TEXT NOT NULL,
    "referee_id" TEXT NOT NULL,
    "referral_id" TEXT NOT NULL,
    "loan_application_id" TEXT NOT NULL,
    "schedule_id" TEXT,
    "payment_id" TEXT NOT NULL,
    "source_repayment_id" TEXT,
    "policy_id" TEXT NOT NULL,
    "policy_version" INTEGER NOT NULL,
    "method_used" "CommissionMethod" NOT NULL,
    "referral_slab_id" TEXT,
    "income_slab_id" TEXT,
    "percent_bps_applied" INTEGER NOT NULL,
    "referral_count_at_event" INTEGER NOT NULL,
    "original_principal" DECIMAL(14,2),
    "agreed_interest_total" DECIMAL(14,2),
    "interest_collected_cumulative" DECIMAL(14,2) NOT NULL,
    "interest_in_this_event" DECIMAL(14,2) NOT NULL,
    "commission_earned" DECIMAL(14,2) NOT NULL,
    "total_entitlement_to_date" DECIMAL(14,2) NOT NULL,
    "payout_status" "CommissionEntryStatus" NOT NULL DEFAULT 'ACCRUED',
    "transaction_date" TIMESTAMP(3) NOT NULL,
    "reversed_entry_id" TEXT,
    "hold_reason" TEXT,
    "metadata_json" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_payouts" (
    "id" TEXT NOT NULL,
    "referrer_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "CommissionPayoutStatus" NOT NULL DEFAULT 'PENDING',
    "initiated_by_id" TEXT,
    "initiated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMP(3),
    "failure_reason" TEXT,
    "external_ref" TEXT,
    "payout_payment_id" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_payout_entries" (
    "payout_id" TEXT NOT NULL,
    "commission_entry_id" TEXT NOT NULL,
    "amount_included" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "commission_payout_entries_pkey" PRIMARY KEY ("payout_id","commission_entry_id")
);

-- CreateTable
CREATE TABLE "membership_rewards" (
    "id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "referrer_id" TEXT NOT NULL,
    "referee_id" TEXT NOT NULL,
    "referral_id" TEXT NOT NULL,
    "reward_policy_id" TEXT NOT NULL,
    "reward_policy_version" INTEGER NOT NULL,
    "reward_amount" DECIMAL(14,2) NOT NULL,
    "status" "MembershipRewardStatus" NOT NULL DEFAULT 'PENDING',
    "source_payment_id" TEXT,
    "approved_by_id" TEXT,
    "approved_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "reversal_reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_rewards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commission_policies_version_key" ON "commission_policies"("version");

-- CreateIndex
CREATE INDEX "commission_policies_status_effective_from_idx" ON "commission_policies"("status", "effective_from");

-- CreateIndex
CREATE INDEX "commission_referral_slabs_policy_id_min_count_idx" ON "commission_referral_slabs"("policy_id", "min_count");

-- CreateIndex
CREATE INDEX "commission_income_slabs_policy_id_min_amount_idx" ON "commission_income_slabs"("policy_id", "min_amount");

-- CreateIndex
CREATE INDEX "commission_policy_history_policy_id_version_idx" ON "commission_policy_history"("policy_id", "version");

-- CreateIndex
CREATE INDEX "membership_phases_phase_deactivated_at_idx" ON "membership_phases"("phase", "deactivated_at");

-- CreateIndex
CREATE UNIQUE INDEX "membership_enrollments_user_id_key" ON "membership_enrollments"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_enrollments_payment_id_key" ON "membership_enrollments"("payment_id");

-- CreateIndex
CREATE INDEX "membership_enrollments_verification_status_approved_at_idx" ON "membership_enrollments"("verification_status", "approved_at");

-- CreateIndex
CREATE UNIQUE INDEX "membership_enrollments_phase_phase1_sequence_key" ON "membership_enrollments"("phase", "phase1_sequence");

-- CreateIndex
CREATE UNIQUE INDEX "membership_reward_policies_version_key" ON "membership_reward_policies"("version");

-- CreateIndex
CREATE INDEX "membership_reward_policies_status_effective_from_idx" ON "membership_reward_policies"("status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_idempotency_key_key" ON "commission_entries"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_reversed_entry_id_key" ON "commission_entries"("reversed_entry_id");

-- CreateIndex
CREATE INDEX "commission_entries_referrer_id_payout_status_idx" ON "commission_entries"("referrer_id", "payout_status");

-- CreateIndex
CREATE INDEX "commission_entries_referee_id_idx" ON "commission_entries"("referee_id");

-- CreateIndex
CREATE INDEX "commission_entries_payment_id_idx" ON "commission_entries"("payment_id");

-- CreateIndex
CREATE INDEX "commission_entries_transaction_date_idx" ON "commission_entries"("transaction_date");

-- CreateIndex
CREATE UNIQUE INDEX "commission_payouts_payout_payment_id_key" ON "commission_payouts"("payout_payment_id");

-- CreateIndex
CREATE INDEX "commission_payouts_referrer_id_status_idx" ON "commission_payouts"("referrer_id", "status");

-- CreateIndex
CREATE INDEX "commission_payouts_status_initiated_at_idx" ON "commission_payouts"("status", "initiated_at");

-- CreateIndex
CREATE INDEX "commission_payout_entries_commission_entry_id_idx" ON "commission_payout_entries"("commission_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_rewards_idempotency_key_key" ON "membership_rewards"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "membership_rewards_referral_id_key" ON "membership_rewards"("referral_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_rewards_source_payment_id_key" ON "membership_rewards"("source_payment_id");

-- CreateIndex
CREATE INDEX "membership_rewards_referrer_id_status_idx" ON "membership_rewards"("referrer_id", "status");

-- CreateIndex
CREATE INDEX "membership_rewards_status_approved_at_idx" ON "membership_rewards"("status", "approved_at");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_enrollment_payment_id_key" ON "referrals"("enrollment_payment_id");

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_enrollment_payment_id_fkey" FOREIGN KEY ("enrollment_payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_policies" ADD CONSTRAINT "commission_policies_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_referral_slabs" ADD CONSTRAINT "commission_referral_slabs_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "commission_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_income_slabs" ADD CONSTRAINT "commission_income_slabs_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "commission_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_policy_history" ADD CONSTRAINT "commission_policy_history_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "commission_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_enrollments" ADD CONSTRAINT "membership_enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_enrollments" ADD CONSTRAINT "membership_enrollments_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_reward_policies" ADD CONSTRAINT "membership_reward_policies_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_referrer_id_fkey" FOREIGN KEY ("referrer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_referee_id_fkey" FOREIGN KEY ("referee_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_loan_application_id_fkey" FOREIGN KEY ("loan_application_id") REFERENCES "loan_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "repayment_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_source_repayment_id_fkey" FOREIGN KEY ("source_repayment_id") REFERENCES "repayments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "commission_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_reversed_entry_id_fkey" FOREIGN KEY ("reversed_entry_id") REFERENCES "commission_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_referrer_id_fkey" FOREIGN KEY ("referrer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_initiated_by_id_fkey" FOREIGN KEY ("initiated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_payout_payment_id_fkey" FOREIGN KEY ("payout_payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payout_entries" ADD CONSTRAINT "commission_payout_entries_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "commission_payouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payout_entries" ADD CONSTRAINT "commission_payout_entries_commission_entry_id_fkey" FOREIGN KEY ("commission_entry_id") REFERENCES "commission_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_rewards" ADD CONSTRAINT "membership_rewards_referrer_id_fkey" FOREIGN KEY ("referrer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_rewards" ADD CONSTRAINT "membership_rewards_referee_id_fkey" FOREIGN KEY ("referee_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_rewards" ADD CONSTRAINT "membership_rewards_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_rewards" ADD CONSTRAINT "membership_rewards_reward_policy_id_fkey" FOREIGN KEY ("reward_policy_id") REFERENCES "membership_reward_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_rewards" ADD CONSTRAINT "membership_rewards_source_payment_id_fkey" FOREIGN KEY ("source_payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

