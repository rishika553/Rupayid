-- Funds application flow: repayment frequency, admin interest at approval,
-- snapshot of locked terms, revision-pending acceptance state, product-level
-- tenure/frequency configuration.
--
-- All additions are nullable or defaulted so existing rows and previously
-- approved applications remain untouched.

-- Repayment frequency (monthly / weekly / daily)
CREATE TYPE "RepaymentFrequency" AS ENUM ('MONTHLY', 'WEEKLY', 'DAILY');

-- New application status used when an admin revises terms and the customer
-- must re-accept before disbursement.
ALTER TYPE "LoanApplicationStatus" ADD VALUE IF NOT EXISTS 'REVISION_PENDING';

-- LoanProduct: admin configuration surface for allowed frequencies, allowed
-- tenures per frequency and whether repayments are enabled.
ALTER TABLE "loan_products"
  ADD COLUMN "allowedFrequencies" "RepaymentFrequency"[] NOT NULL DEFAULT ARRAY['MONTHLY']::"RepaymentFrequency"[],
  ADD COLUMN "tenureOptionsConfig" JSONB,
  ADD COLUMN "isRepaymentEnabled" BOOLEAN NOT NULL DEFAULT TRUE;

-- LoanApplication: request-time repayment frequency plus approval-time
-- snapshot columns (admin-decided interest amount, total payable, locked
-- installment count/amount, revised-terms acceptance timestamp).
ALTER TABLE "loan_applications"
  ADD COLUMN "repaymentFrequency" "RepaymentFrequency" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "snapshotInterestAmount" DECIMAL(12,2),
  ADD COLUMN "snapshotTotalPayable" DECIMAL(12,2),
  ADD COLUMN "snapshotInstallmentAmount" DECIMAL(12,2),
  ADD COLUMN "snapshotInstallmentCount" INTEGER,
  ADD COLUMN "revisedTermsAcceptedAt" TIMESTAMP(3);
