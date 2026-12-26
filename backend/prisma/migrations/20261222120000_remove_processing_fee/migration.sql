-- Remove processing fee from product rate card and loan applications.
-- Total payable is now principal + interest only.

ALTER TABLE "loan_products" DROP COLUMN "processingFeeRate";
ALTER TABLE "loan_applications" DROP COLUMN "processingFee";
