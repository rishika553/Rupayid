-- Additive only: new enum value and a nullable column. No data is changed.
ALTER TYPE "RepaymentFrequency" ADD VALUE IF NOT EXISTS 'ONE_TIME';

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notification_preferences" JSONB;
