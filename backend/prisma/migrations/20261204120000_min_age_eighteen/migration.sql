-- Set minimum age to 18 (inclusive); keep maximum age cap disabled.

UPDATE "eligibility_rules"
SET
  "value" = '18'::jsonb,
  "operator" = 'GREATER_THAN_OR_EQUAL',
  "status" = 'ACTIVE',
  "description" = 'Borrower must be 18 or older',
  "updatedAt" = NOW()
WHERE "key" = 'min_age';

UPDATE "eligibility_rules"
SET
  "status" = 'INACTIVE',
  "description" = 'Upper age cap disabled',
  "updatedAt" = NOW()
WHERE "key" = 'max_age';

-- Refresh the active rule version snapshot so the engine reads value 18.
UPDATE "eligibility_rule_versions" v
SET
  "ruleJson" = jsonb_set(
    jsonb_set(
      jsonb_set(v."ruleJson", '{value}', '18'::jsonb, true),
      '{operator}', '"GREATER_THAN_OR_EQUAL"'::jsonb, true
    ),
    '{ruleType}', '"AGE"'::jsonb, true
  ),
  "updatedAt" = NOW()
FROM "eligibility_rules" r
WHERE v."ruleId" = r."id" AND r."key" = 'min_age' AND v."status" = 'ACTIVE';
