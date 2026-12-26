# Commission & Membership Rewards — Rollout Checklist

Follow in order. Each step is reversible unless marked **one-way**.

## 0. Prerequisites

- [ ] Code merged to `main` and deployed to staging.
- [ ] Database backup of the target environment taken.
- [ ] A test customer with a disbursed loan available in staging.
- [ ] Two admin accounts available: one with `ADMIN` only, one with `FINANCE_ADMIN` (to verify role enforcement).

## 1. Run migrations

```
pnpm db:migrate
```

Applies three pending migrations in order:
1. `20261204120000_min_age_eighteen`
2. `20261204130000_disable_income_rule`
3. `20261210120000_commission_system` — adds 11 tables, 10 enums, 2 enum extensions, 2 Referral columns.

Rollback: restore from backup. Prisma does not generate down migrations.

## 2. Reseed roles + ledgers + default policies

```
pnpm db:seed
```

This is idempotent (uses `upsert` + `findFirst` guards). It will:
- Create `FINANCE_ADMIN` role and grant it to `admin@rupayaid.com`.
- Create ledgers `GL-010 Commission Payable`, `GL-011 Membership Rewards Payable`.
- Create commission policy v1 (ACTIVE) with the FRD slabs: 1–2 → 10%, 3–5 → 15%, 6–10 → 20%, 11+ → 25%.
- Create membership reward policy v1 (ACTIVE, FIXED ₹100).
- Create `membership_phases` row with phase=PHASE_1, threshold=100.
- Insert four `SystemSetting` keys: `commission.enabled` (false), `commission.first_100_threshold` (100), `commission.membership_fee` (365), `commission.min_payout_amount` (0).

## 3. Smoke-test in staging with flag OFF

Verify that **nothing changes** for ordinary customers:
- [ ] Customer makes an EMI repayment. Payment settles normally. `commission_entries` has **zero** new rows.
- [ ] Admin opens `/admin/commissions` — dashboard loads, says 0 entries.
- [ ] Customer opens `/earnings` (web) and `/earnings` (mobile) — all totals ₹0.00, "No earnings yet" empty state.

## 4. Admin creates a policy (optional — v1 is already active)

- [ ] `FINANCE_ADMIN` opens `/admin/commissions/config` → "Create REFERRAL_COUNT draft" → publishes it.
- [ ] Verify `commission_policies` has a new ACTIVE row and the old one is RETIRED with `effectiveTo` set.
- [ ] Verify `commission_policy_history` has a snapshot row.
- [ ] Verify an audit log row `COMMISSION_POLICY_PUBLISHED` exists.
- [ ] Verify a plain `ADMIN` (without `FINANCE_ADMIN`) gets 403 on create/publish.

## 5. Flip the master switch

**One-way sense-check: coordinate with ops before turning on.**

In staging:
```sql
UPDATE system_settings SET value = 'true'::jsonb WHERE key = 'commission.enabled';
```

Or via an admin UI once a settings page exists. The flag is read **inside the repayment settlement transaction**, so the next EMI payment triggers commission accrual.

## 6. Trigger a real commission entry in staging

- [ ] Ensure the test customer is referred by someone (`Referral.status ∈ {ACCEPTED, CONVERTED}`, loan `DISBURSED` or later).
- [ ] Have the referred customer pay an EMI.
- [ ] Check `commission_entries` — one row, `payoutStatus=ACCRUED`, `idempotencyKey = payment.id`.
- [ ] Replay the Razorpay webhook (same `eventId`). Verify **no second row** was created (idempotency via `applyProviderOutcome` + `UNIQUE` on `idempotencyKey`).
- [ ] Open `/admin/commissions` — totals reflect the entry.
- [ ] Open `/earnings` as the referrer — row appears with status `ACCRUED`.

## 7. Admin approves + builds + pays a payout batch

- [ ] `/admin/commissions` → ledger → approve the entry → status becomes `APPROVED`.
- [ ] `POST /api/admin/commissions/payouts` with the approved entry id(s). Payout row created with status `PENDING`.
- [ ] `POST /api/admin/commissions/payouts/:id/mark-paid` with the external reference (bank transfer UTR / RazorpayX txn id). Payout moves to `PAID`, every included `commission_entries` row updates to `PAID` atomically.
- [ ] Verify audit rows: `COMMISSION_APPROVED`, `COMMISSION_PAID`.

## 8. Membership rollout (separate switch — just the admin approval)

- [ ] A customer pays ₹365 via `PaymentType.MEMBERSHIP_FEE`. (Customer flow to initiate this payment is **not yet built** — route via Razorpay Order with `type: 'MEMBERSHIP_FEE'` manually or wait for the follow-up UI.)
- [ ] Verify `membership_enrollments` row created, `verificationStatus=PENDING`.
- [ ] Admin approves at `/api/admin/membership/enrollments/:id/approve`. If this is one of the first 100 approvals, `phase1Sequence` is assigned atomically.
- [ ] Verify `membership_rewards` row generated with status `PENDING`, `rewardAmount=100.00`, `idempotencyKey = payment.id`.
- [ ] Admin approves the reward, then marks it paid.
- [ ] When the 100th approval lands, `membership_phases` auto-transitions: old PHASE_1 gets `deactivatedAt`, new PHASE_2 row inserted. Verify via `GET /api/admin/membership/phase`.

## 9. Kill switch (if anything goes wrong)

```sql
UPDATE system_settings SET value = 'false'::jsonb WHERE key = 'commission.enabled';
```

No further commission entries will accrue. Rows already `ACCRUED` stay put until an admin approves or marks them `ON_HOLD`.

To freeze payouts without touching the flag:
```sql
UPDATE commission_entries SET payout_status = 'ON_HOLD', hold_reason = '<reason>'
  WHERE payout_status IN ('ACCRUED', 'APPROVED');
```

## 10. Production promotion

Repeat steps 1–3 in production. Leave `commission.enabled` **off** for the first deploy. Flip it only after a product-owner go-ahead.

## Known gaps (to plan into Phase 4b / Phase 8)

- No customer-facing UI to initiate a membership payment.
- No admin UI for the commission ledger (approve/hold inline) — the endpoints exist, consumed via the API only.
- No admin UI for the build-payout batch — endpoint only.
- No admin UI for membership enrollments / rewards — endpoint only.
- No CSV/XLSX report export (endpoint returns grouped JSON).
- No RazorpayX Payouts integration — manual `mark-paid` only (per Q9 decision).
- No deep-link from mobile Referral to Earnings.

## References

- Plan: [`../REFERRAL_COMMISSION_IMPLEMENTATION_PLAN.md`](../REFERRAL_COMMISSION_IMPLEMENTATION_PLAN.md)
- Decisions: [`TECHNICAL_DECISIONS.md`](TECHNICAL_DECISIONS.md) → "2026-12-10 — Referral commission & membership rewards program".
- Change log: [`DEVELOPMENT_LOG.md`](DEVELOPMENT_LOG.md) → "2026-12-10 — Referral Commission & Membership Rewards (plan + Phases 1–7)".
