-- Income is no longer collected on loan applications, so disable the min_income rule.
-- Without this change, eligibility stays in ADDITIONAL_INFORMATION_REQUIRED because
-- the engine has no income fact to evaluate against.
UPDATE "eligibility_rules"
SET
  "status" = 'INACTIVE',
  "description" = 'Income check disabled',
  "updatedAt" = NOW()
WHERE "key" = 'min_income';
