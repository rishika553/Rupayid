# Referral Commission & Reward Management — Implementation Plan

Written for: the RupayAid engineering team. Read before any code is written.

Status: **audit complete, awaiting approval before implementation.**

---

## 1. Existing architecture (what we already have)

### Monorepo layout
`pnpm` workspaces at the repo root:
- [`backend`](backend) — NestJS 10 + Prisma 5 (package name `@rupayaid/api`). Global prefix `api/v1`; admin routes mount under `api/admin` (excluded from the v1 prefix in [backend/src/main.ts](backend/src/main.ts)).
- [`frontend`](frontend) — Next.js 14 App Router, customer portal at `/`, admin portal at `/admin/*` (package `@rupayaid/web`).
- [`mobile`](mobile) — Expo Router (SDK 58, RN 0.88, React 19.3). Bottom-tab layout in [mobile/app/(app)/_layout.tsx](mobile/app/(app)/_layout.tsx).
- [`packages/types`](packages/types), [`packages/ui`](packages/ui), [`packages/config`](packages/config), [`packages/docs`](packages/docs) — shared.

### Backend modules relevant to this feature
| Module | Role in commission system |
|---|---|
| [`referrals`](backend/src/modules/referrals/) | Code generation, validation, signup linkage, phone referrals, admin status update. Reused as-is. |
| [`payments`](backend/src/modules/payments/) | Razorpay order + webhook + settlement + interest allocation. **Primary integration point.** |
| [`ledger`](backend/src/modules/ledger/) | Append-only hash-chained ledger (`ledger_entries.entryHash` + `prevEntryHash`). Reused for commission bookkeeping. |
| [`repayments`](backend/src/modules/repayments/) | Schedule/installment view; thin over `RepaymentSchedule` + `Repayment`. |
| [`admin-auth`](backend/src/modules/admin-auth/) | Separate admin JWT strategy (`AdminAuthGuard`, `admin-jwt`). All `/api/admin/*` routes go through it. |
| [`admin-ops`](backend/src/modules/admin-ops/) | Current admin controller umbrella (loans, disbursements). Pattern to copy for commission admin routes. |
| [`roles`](backend/src/modules/roles/) + [`common/decorators/roles.decorator.ts`](backend/src/common/decorators/roles.decorator.ts) | `@Roles('ADMIN', 'UNDERWRITER', ...)` + `RolesGuard`. Seed only defines `ADMIN` and `UNDERWRITER` — **no `FINANCE` role exists yet** (see risks). |
| [`audit`](backend/src/modules/audit/) | `AuditService.log(...)` — used everywhere. Reuse for every commission mutation. |
| [`notifications`](backend/src/modules/notifications/) | `NotificationsService.publish({ eventType, userId, referenceId, dedupeKey, variables })`. Event enum is hard-coded — needs extension. |
| [`config`](backend/src/modules/config/) | Thin wrapper over `SystemSetting` (`system_settings` table). Scoped settings supported. **Not used for versioned policies** — commission needs its own versioned config tables. |

### Frontend admin portal
Admin shell: [frontend/src/app/admin/layout.tsx](frontend/src/app/admin/layout.tsx) with an `OPERATIONS_NAV` array (Referrals, KYC, Loans, Disbursements, Repayments). Admin API client: [frontend/src/lib/admin-api-client.ts](frontend/src/lib/admin-api-client.ts). Auth state via `useAdminAuth()`.

### Mobile
Tabs: Dashboard, Loans, KYC, Payments, Alerts. Non-tab routes (Repayments, Profile, Referral, Legal) are reachable through the tab registration with `BottomNavigation` filtering. Hooks live in [mobile/src/hooks/use-customer-data.ts](mobile/src/hooks/use-customer-data.ts).

### Prisma models we lean on
| Model | What we use |
|---|---|
| `User` | `id`, `referralCode`, `status`. Already has relations `referralsMade`, `referralsTaken`. |
| `Referral` | `referrerId`, `refereeId`, `status`, `rewardAmount`, `paidAt`. **Missing membership-payment linkage** — see schema deltas below. |
| `LoanApplication` | Not written to by commission flow; read for context (application number, principal, interest). |
| `RepaymentSchedule` | `principalPortion`, `interestPortion`, `paidAmount`. |
| `Repayment` | **Key source of truth.** `interestAllocated` on every successful allocation — this is "interest actually collected." |
| `Payment` | `id`, `userId`, `scheduleId`, `loanApplicationId`, `amount`, `status`, `type`, `idempotencyKey`, `externalId`. Status moves to `SUCCESS` inside `settleSuccessfulPayment`. |
| `PaymentWebhookEvent` | Already keyed by provider `eventId` — reused for webhook idempotency. |
| `LedgerEntry` | Append-only, hash-chained. We'll add two new ledger accounts (see below). |
| `AuditLog` | Universal audit trail. `actionType` is an enum (`AuditLogActionType`); **we must add commission-specific action types or map to `OTHER`** — see risks. |
| `SystemSetting` | Scalar global config (`first_100_threshold`, `membership_fee`, etc.). Not used for the slab tables — those get their own models for history. |

### Payment settlement flow (the integration point)
File: [backend/src/modules/payments/payments.service.ts](backend/src/modules/payments/payments.service.ts) — method `settleSuccessfulPayment` (around line 508).

Inside a single Prisma transaction, after a successful Razorpay webhook / checkout verify:
1. Row-lock the payment and the schedule.
2. Call `allocateRepayment(...)` to split the payment into `principal`, `interest`, `penalty`.
3. Update `Payment.status = SUCCESS`.
4. Update the schedule's `paidAmount` and `status`.
5. Create a `Repayment` row with `interestAllocated` (our commission-eligible fact).
6. Write `PaymentTransaction` rows per split line.
7. Post ledger entries via `postLedger`.

**Commission generation hooks here, inside the same transaction, keyed by `payment.id`.** Doing it after the transaction would risk double-booking on retries; doing it inside gives us free idempotency (step 4 of `applyProviderOutcome` already guards `if (payment.status === 'SUCCESS') return duplicate: true`).

---

## 2. Database changes

New tables (owned by the commission system; existing tables untouched except for a small `Referral` extension).

### Policy / configuration
```
commission_policies            one row per published policy, versioned, with effective_from/effective_to
  id, version, status(DRAFT|ACTIVE|RETIRED), method(REFERRAL_COUNT|INTEREST_INCOME|COMBINED),
  combined_formula(enum: MULTIPLY|MAX|MIN|ADD) - only meaningful when method=COMBINED,
  effective_from, effective_to, published_by, published_at, notes, created_at

commission_referral_slabs      rows attached to a policy
  id, policy_id, min_count, max_count (nullable = "and above"),
  count_window(LIFETIME|MONTHLY|ROLLING_90D|ROLLING_365D), percent_bps (basis points to avoid floats),
  is_active, created_at

commission_income_slabs        rows attached to a policy
  id, policy_id, min_amount, max_amount (nullable), percent_bps, is_active, created_at

commission_policy_history      audit snapshot per published version (immutable JSON blob)
  id, policy_id, version, snapshot_json, published_by, published_at

membership_reward_policies     separate from commission policies
  id, version, status, reward_type(FIXED|PERCENT), reward_amount, reward_percent_bps,
  eligibility_rules_json, effective_from, effective_to, published_by, published_at, notes
```

Why a separate `policies` table (not `SystemSetting`): we need version history, effective dates, and an audit trail per published policy. `SystemSetting` is one row per key, no history.

### Membership phase state
```
membership_phases               one active row at a time (plus one "upcoming" if admin schedules)
  id, phase(PHASE_1|PHASE_2), threshold_customers (nullable for phase 2),
  activated_at, deactivated_at, activated_by

membership_enrollments          one per enrolled customer, replaces ad-hoc flags
  id, user_id (unique), phase(PHASE_1|PHASE_2),
  phase_1_sequence (nullable integer — assigned atomically for first-100 ordering),
  enrollment_fee (Decimal, 0 for phase 1),
  payment_id (FK -> payments.id, nullable for phase 1),
  verification_status(PENDING|APPROVED|REJECTED),
  approved_by, approved_at, created_at
```

### Commission ledger (business-level; not the accounting ledger)
```
commission_entries              one row per generated commission event
  id, idempotency_key (= payment_id or payment_id + policy_version — unique),
  referrer_id, referee_id, referral_id (FK -> referrals.id),
  loan_application_id, schedule_id, payment_id, source_repayment_id,
  policy_id, policy_version,
  method_used (snapshot: REFERRAL_COUNT|INTEREST_INCOME|COMBINED),
  referral_slab_id (nullable), income_slab_id (nullable),
  percent_bps_applied,
  original_principal, agreed_interest_total, interest_collected_cumulative,
  interest_in_this_event (= Repayment.interestAllocated),
  total_entitlement_to_date (sum snapshot), commission_earned_in_this_event,
  commission_approved, commission_paid, remaining_entitlement,
  payout_status(ACCRUED|APPROVED|ON_HOLD|PAID|REVERSED|FAILED),
  transaction_date, metadata_json, created_at, updated_at

commission_payouts              batch or single payout record
  id, referrer_id, amount, status(PENDING|PROCESSING|PAID|FAILED),
  initiated_by, initiated_at, paid_at, failure_reason, external_ref,
  payout_payment_id (FK -> payments.id, nullable)

commission_payout_entries       many-to-many: which commission entries settled in which payout
  payout_id, commission_entry_id, amount_included
  PK(payout_id, commission_entry_id)

membership_rewards              one row per membership payment that generates a reward
  id, idempotency_key (= membership_payment.id), referrer_id, referee_id,
  reward_policy_id, reward_policy_version, reward_amount,
  status(PENDING|APPROVED|ON_HOLD|PAID|REVERSED|REJECTED),
  source_payment_id, approved_by, approved_at, paid_at, reversal_reason, created_at
```

### Extensions to existing tables
```
Referral (extend)
  + enrollmentPaymentId  (FK -> payments.id, nullable)   -- links the ₹365 membership payment
  + enrollmentPhase      (PHASE_1|PHASE_2 nullable)

Payment.type (enum)
  + MEMBERSHIP_FEE
  + COMMISSION_PAYOUT

AuditLogActionType (enum)
  + COMMISSION_POLICY_PUBLISHED
  + COMMISSION_ACCRUED
  + COMMISSION_APPROVED
  + COMMISSION_HELD
  + COMMISSION_PAID
  + COMMISSION_REVERSED
  + MEMBERSHIP_ENROLLMENT_APPROVED
  + MEMBERSHIP_REWARD_GENERATED
  + MEMBERSHIP_REWARD_PAID

Ledger seed
  + GL-010 "Commission Payable" (type=INTERNAL, category=PAYABLE)
  + GL-011 "Membership Rewards Payable"
```

All new rows use `Decimal(14, 2)` for money, `BigInt` nowhere (we already have `Decimal` convention). Percentages stored as **basis points integers** (`percent_bps`), never floats — `20.5%` is `2050`.

---

## 3. New backend modules (NestJS)

Follow the existing one-domain-per-module shape under [backend/src/modules/](backend/src/modules/):

- **`commission-config`** — CRUD for policies (admin only), publishing with version bump, effective-date validation, history viewer.
- **`commission`** — core engine: given a `Repayment` row, compute and persist `commission_entries`. Exposes `onInterestCollected(tx, repayment)` called from `payments.service.ts`.
- **`commission-ledger`** — admin read/approve/hold; customer read.
- **`commission-payouts`** — batch build, execute via Razorpay Payouts API or manual mark-paid; status reconciliation.
- **`membership`** — phase state (Phase 1 vs Phase 2), enrollment, first-100 ordering with a serializable transaction + unique sequence column.
- **`membership-rewards`** — generate + approve + pay rewards triggered by a membership payment.

**Do not duplicate the referrals module.** The existing `referrals` module stays canonical; commission reads `Referral` rows and writes to its own tables.

### Hook sites in existing code (minimal edits)
| Existing file | What changes |
|---|---|
| [backend/src/modules/payments/payments.service.ts](backend/src/modules/payments/payments.service.ts) | In `settleSuccessfulPayment`, after the `tx.repayment.create(...)` call, invoke `commissionService.onInterestCollected(tx, repayment, payment)` **inside the same transaction**. For `MEMBERSHIP_FEE` payments, call `membershipService.onMembershipPaid(tx, payment)`. |
| [backend/src/modules/payments/payments.service.ts](backend/src/modules/payments/payments.service.ts) | `handleProviderWebhook` and `verifyCheckoutSignature` already idempotent via `applyProviderOutcome`; no change needed. |
| [backend/prisma/seed.ts](backend/prisma/seed.ts) | Add roles `FINANCE_ADMIN`, seed `GL-010` + `GL-011` ledgers, default commission policy v1, default membership reward policy v1, Phase 1 row with threshold 100. |
| [backend/src/modules/notifications/notifications.service.ts](backend/src/modules/notifications/notifications.service.ts) | Add new event types: `COMMISSION_ACCRUED`, `COMMISSION_APPROVED`, `COMMISSION_PAID`, `MEMBERSHIP_REWARD_GENERATED`. |
| [backend/src/modules/admin-ops/](backend/src/modules/admin-ops/) | Pattern to copy for commission admin controller(s). |

---

## 4. API endpoints

All customer routes under `/api/v1/*`, admin routes under `/api/admin/*` (matches current prefix rules).

### Customer
- `GET  /api/v1/referrals/me` **exists** — extend response: `tier` block already lives in `referral-tiers.ts`; **do not duplicate here**. Keep tier data read from the referral page helpers.
- `GET  /api/v1/commissions/me/summary` → totals: `totalEarned`, `pending`, `approved`, `paid`, `onHold`, `availableForPayout`, `currentSlab`, `currentPercentBps`, `nextSlab`, `referralsToNextSlab`.
- `GET  /api/v1/commissions/me/ledger?page&cursor` → paginated `commission_entries` (sensitive fields of referees redacted to first-name + initial).
- `GET  /api/v1/commissions/me/rewards` → membership rewards for me.
- `GET  /api/v1/commissions/me/payouts` → my payout history.

### Admin
- `GET  /api/admin/commissions/dashboard` → the metric block (same fields as the admin dashboard screen).
- `GET  /api/admin/commissions/config` → active policy + history list.
- `POST /api/admin/commissions/config/draft` → create a new draft policy.
- `PATCH /api/admin/commissions/config/draft/:id` → edit a draft (slabs, method, effective_from).
- `POST /api/admin/commissions/config/:id/publish` → publish a draft (atomic version bump + retire previous ACTIVE on the same `effective_from`).
- `GET  /api/admin/commissions/ledger?filters` → paginated commission entries across all customers.
- `POST /api/admin/commissions/:id/approve` → ACCRUED → APPROVED.
- `POST /api/admin/commissions/:id/hold` → APPROVED/ACCRUED → ON_HOLD with reason.
- `POST /api/admin/commissions/:id/release` → ON_HOLD → APPROVED.
- `POST /api/admin/commissions/payouts` → build a payout batch from selected commission entries (status=APPROVED).
- `POST /api/admin/commissions/payouts/:id/execute` → initiate the actual disbursement (uses the same payment provider).
- `POST /api/admin/commissions/payouts/:id/mark-paid` → manual settlement.
- `GET  /api/admin/commissions/reports?from&to&format=csv|json` → aggregate reports.
- `GET  /api/admin/commissions/audit` → policy-change audit trail.
- `GET  /api/admin/membership/enrollments?status` + `POST /api/admin/membership/enrollments/:id/approve|:id/reject`.
- `GET  /api/admin/membership/rewards` + approve/hold/pay routes mirroring commission.
- `GET  /api/admin/membership/phase` + `POST /api/admin/membership/phase/transition` (Phase 1 → Phase 2 override; also triggers automatically when the 100-customer threshold is hit).

Guard every admin route with `@Roles('ADMIN')` plus a new `@Roles('FINANCE_ADMIN')` where applicable. **All mutating routes also go through the existing admin JWT guard** and write an `AuditLog` row.

---

## 5. Admin portal screens

Add under [frontend/src/app/admin/](frontend/src/app/admin/) with the same layout + `adminApiClient` pattern as the existing Referrals admin page.

New nav entries in `OPERATIONS_NAV` (or a new `FINANCE_NAV` section): Commissions, Memberships.

1. **Commission Dashboard** (`/admin/commissions`) — metric cards + 30-day chart.
2. **Referral Count Slabs** (`/admin/commissions/config/referral-slabs`) — editable table, draft/publish flow.
3. **Interest Income Slabs** (`/admin/commissions/config/income-slabs`).
4. **Combined Commission Config** (`/admin/commissions/config/combined`) — picks method, combined_formula, effective dates.
5. **Membership Reward Config** (`/admin/memberships/rewards/config`).
6. **Commission Ledger** (`/admin/commissions/ledger`) — filter by referrer, referee, status, date range.
7. **Approval & Hold Management** (`/admin/commissions/queue`).
8. **Payout Management** (`/admin/commissions/payouts`) — build batch, review, execute, reconcile.
9. **Commission Reports** (`/admin/commissions/reports`).
10. **Configuration Audit History** (`/admin/commissions/history`).
11. **Membership Enrollments** (`/admin/memberships/enrollments`) — Phase 1 approvals + Phase 2 enrollment review.

All use `@rupayaid/ui` primitives already in the admin pages. All data flows through typed methods on `adminApiClient`.

---

## 6. Mobile screens

Add to [mobile/app/(app)/](mobile/app/(app)/) with new sub-routes. Does **not** add a new bottom tab — enters from the existing Referral screen's "My earnings" card and the profile menu.

1. **My Earnings** (`/(app)/earnings/index`) — headline totals, slab progress.
2. **Interest-Based Commission** (`/(app)/earnings/commission`) — list of entries, drill-in to detail.
3. **Membership Referral Rewards** (`/(app)/earnings/rewards`).
4. **Payout History** (`/(app)/earnings/payouts`).
5. **Referral Performance Dashboard** — merged into the existing [mobile/app/(app)/referral.tsx](mobile/app/(app)/referral.tsx) under a "Performance" section; no duplicate screen.
6. **Individual Referral Commission Detail** (`/(app)/earnings/commission/[id]`).

Everything renders from the backend's `/commissions/me/*` endpoints — no number is calculated on-device.

---

## 7. Integration points (changes to existing files)

| File | Change | Risk |
|---|---|---|
| [backend/src/modules/payments/payments.service.ts](backend/src/modules/payments/payments.service.ts) | Add two injected services (commission, membership); call hooks inside `settleSuccessfulPayment`'s transaction. | **High** — this is the hottest path; every repayment goes through it. Tests must cover duplicate webhooks, partial payment, failed payment, dispute. |
| [backend/src/modules/payments/dto/create-payment.dto.ts](backend/src/modules/payments/dto/create-payment.dto.ts) | Add `MEMBERSHIP_FEE` as an allowed type on the customer-initiated path. | Low. |
| [backend/src/modules/notifications/notifications.service.ts](backend/src/modules/notifications/notifications.service.ts) | Extend `CustomerNotificationEvent` union + copy map + routing. | Low — additive. |
| [backend/src/modules/admin-auth/admin-auth.service.ts](backend/src/modules/admin-auth/admin-auth.service.ts) | No change — `FINANCE_ADMIN` role is seeded, existing `UsersOnRoles` carries it. | None. |
| [backend/prisma/schema.prisma](backend/prisma/schema.prisma) | Adds ~9 new models, 2 enum extensions, 1 new `Referral` column. | Medium — one migration, backfill nothing (all new rows start empty). |
| [backend/prisma/seed.ts](backend/prisma/seed.ts) | Seed 2 new ledgers, 1 default commission policy, 1 default reward policy, Phase 1 row, `FINANCE_ADMIN` role. | Low. |
| [frontend/src/app/admin/layout.tsx](frontend/src/app/admin/layout.tsx) | Add `Commissions` and `Memberships` to `OPERATIONS_NAV`. | Low. |
| [frontend/src/lib/admin-api-client.ts](frontend/src/lib/admin-api-client.ts) | Add typed methods for the new admin endpoints. | Low. |
| [frontend/src/hooks/use-customer-data.ts](frontend/src/hooks/use-customer-data.ts) | Add `useMyCommissionSummary/Ledger/Rewards/Payouts`. | Low. |
| [mobile/src/hooks/use-customer-data.ts](mobile/src/hooks/use-customer-data.ts) | Mirror the new customer hooks. | Low. |
| [mobile/app/(app)/_layout.tsx](mobile/app/(app)/_layout.tsx) | Register the new `earnings` stack (doesn't appear in the bottom bar — filtered by `BottomNavigation`). | Low. |

**What stays unchanged** (per "do not break existing features"): the referrals module, the loans module, the KYC module, the eligibility engine, authentication flows, the existing ledger chain.

---

## 8. Risks & dependencies

1. **Hot path edit in `payments.service.ts`.** The commission hook sits inside the repayment-settlement transaction. If it throws, the whole repayment rolls back — which protects consistency but means a commission bug can block legitimate payments. Mitigation: all logic in the hook is read-only against policy tables + one write to `commission_entries`; comprehensive unit tests + a feature-flag system setting (`commission.enabled`) to kill-switch the hook without a deploy.

2. **No `FINANCE_ADMIN` role today.** Current seed only has `ADMIN` + `UNDERWRITER`. We need to add it and update the seed; existing admins without the role will **not** see the commission screens. Decision needed: should `ADMIN` implicitly include `FINANCE_ADMIN`?

3. **`AuditLogActionType` is an enum in Prisma.** Adding new values is a migration (Postgres enum add is online but Prisma requires a schema bump). Mitigation: bundle with the main schema migration.

4. **First-100 concurrency.** Two simultaneous registrations finishing at #99 and #100 could both read "99 enrolled" and both get sequence #100. Fix: assign `phase_1_sequence` via a serializable transaction that `SELECT MAX(phase_1_sequence) FOR UPDATE` inside a row-locked `membership_phases` row, or use a Postgres sequence attached to the phase row. Will use a `unique(phase_1_sequence) where phase = 'PHASE_1'` constraint as backstop.

5. **Razorpay Payouts needs separate account setup.** The current Razorpay integration is **collect** mode (Orders API). Payouts needs Razorpay X / RazorpayX Payouts API, which has its own credentials and KYC. Interim option: `mark-paid` manual flow until the Payouts account is live. Decision needed.

6. **Double-counting after a webhook replay.** Guarded by `commission_entries.idempotency_key = payment_id` with `UNIQUE`. A replayed webhook that re-enters `settleSuccessfulPayment` will fail the duplicate-status check before reaching the commission hook; even if that check is bypassed, the unique constraint fires.

7. **Interest allocation vs. collected interest.** Our fact is `Repayment.interestAllocated`. The allocator in [backend/src/modules/payments/repayment-allocation.ts](backend/src/modules/payments/repayment-allocation.ts) fills penalty → interest → principal buckets in order. A partial payment that covers only penalty generates **zero commission** — this is correct per FRD §E ("never on principal / unpaid interest"). Tests must cover this explicitly.

8. **Reversals and refunds.** `PaymentType` has `REVERSAL`, `REFUND`, `CHARGEBACK`. Current code does **not** process these back through `settleSuccessfulPayment`. We need an inverse path: `commission.onInterestReversed(tx, originalPayment, amount)` that posts a negative `commission_entries` row (status `REVERSED`), and if the original was already PAID, create a clawback entry. Decision needed on clawback mechanics (see unresolved #6).

9. **Policy versioning and locked-in rate.** FRD §9.3 asks whether the rate is locked at funding or evaluated at collection. Our schema supports either — we store `policy_version` on every `commission_entries` row. The engine behavior needs an admin-level decision before coding.

10. **No encrypted-value storage for secrets in `SystemSetting`.** `isEncrypted` is reserved but unused. Commission config values are not secrets (percentages, thresholds), so fine. Payout provider credentials go in `.env`.

11. **Mobile RN 0.88 / React 19.3 / Expo 58.** New screens must respect the existing `@/ui/components` and `@/ui/premium` primitives — no new native deps.

12. **Decimal arithmetic.** All money math uses `Prisma.Decimal` already in payment code. Percentages as `bps` keeps intermediate math integer-friendly: `commission = interest.mul(bps).div(10000)`. Rounding: `toDecimalPlaces(2, Decimal.ROUND_DOWN)` to never over-credit.

13. **Admin portal needs `FINANCE_ADMIN` role seeded + at least one user granted.** Dev experience: `pnpm db:seed` should grant it to the seeded admin user. Decision noted.

---

## 9. Business decisions (locked 2026-12-10)

| # | Decision |
|---|---|
| Q1 | **Future only.** New slabs apply only to interest collected after the policy's `effective_from`. `commission_entries` keep their historical `policy_version`. |
| Q2 | **Cumulative** interest across all of a referee's loans, over `count_window` (default LIFETIME). |
| Q3 | **Evaluated at collection** — ACTIVE policy + current referral count at the moment interest hits `Repayment.interestAllocated`. |
| Q4 | **Qualifying referral** = `Referral.status` ∈ `ACCEPTED/CONVERTED` AND the referee has a `LoanApplication` in `DISBURSED` or later. |
| Q5 | **No minimum payout.** Admin builds batches manually. |
| Q6 | **Debit next accrual** — a refund/reversal after commission is paid creates a negative `commission_entries` row that offsets the referrer's next accrual (status `REVERSED`). |
| Q7 | **First-100 = APPROVED** `MembershipEnrollment` rows ordered by `approved_at`. Pending/rejected don't take a slot. |
| Q8 | **Separate `FINANCE_ADMIN` role.** Plain `ADMIN` is view-only on commission mutations. |
| Q9 | **Manual mark-paid** at launch. RazorpayX Payouts integration deferred to a follow-up once the account is live. |
| Q10 | **Multiply** — when method = COMBINED, `effective_bps = round(referral_bps × income_bps / 10000)`. |

---

## 9a. (archived) Open questions at plan time

The FRD §9 explicitly says not to invent these. My preferred default is first in each list but I will not implement until you pick.

### Q1 — Do new slabs apply retroactively?
> *"Should new referral slabs apply to existing referred customers or only future interest collections?"*
- **A (recommended):** Only future interest collections; `commission_entries` created before the publish date keep their historical `policy_version`. Clean, auditable.
- **B:** Retroactive — recompute pending entries on publish. More complex, higher risk of over/under-crediting.

### Q2 — How is interest income measured for slab lookup?
- **A (recommended):** Cumulative interest collected across all of this referee's loans, over `count_window` (LIFETIME/MONTHLY/ROLLING).
- **B:** Per funding transaction (this one payment only).
- **C:** Per funding account / loan application.

### Q3 — When is the commission percentage evaluated?
- **A (recommended):** At the moment interest is collected (uses the ACTIVE policy and the current referral count). Simpler, matches cash-accounting mental model.
- **B:** Locked when the referral converts (first successful loan), stored on the referral row.
- **C:** Locked when funding happens, stored on the loan application.

### Q4 — Referral eligibility definition
What counts as a "qualifying referral" for the commission system? Options:
- **A (recommended):** Referee has `Referral.status = ACCEPTED` or later AND has a `LoanApplication` that reached `DISBURSED` or later.
- **B:** Referee has paid at least one EMI successfully.
- **C:** Referee's KYC is `APPROVED`.

### Q5 — Minimum payout amount
No minimum in the current schema. Should admin set one (e.g. ₹100) below which balances roll forward? Default: **no minimum, admin builds batches manually.**

### Q6 — Clawback after refund of interest
If a customer's interest payment is refunded/reversed after the referrer was already **paid** their commission, what happens? Options:
- **A (recommended):** Debit against the referrer's next commission accrual; the `commission_entries` for the reversal has negative amount and `payout_status = REVERSED`.
- **B:** Admin manually recovers; system only flags.
- **C:** No recovery after payout — accept the loss.

### Q7 — First-100 qualifying definition
> *"What exactly counts toward the first 100 qualifying customers?"*
- **A (recommended):** The 100 users whose `MembershipEnrollment.verification_status = APPROVED` ordered by `approved_at`. Pending/rejected do not take a slot.
- **B:** The first 100 registrations (any status).
- **C:** The first 100 to pass KYC.

### Q8 — Finance role semantics
Should `ADMIN` implicitly include commission-management permissions, or do we require a separate `FINANCE_ADMIN` and strip commission access from plain admins? Default: **separate role, `ADMIN` has view-only, `FINANCE_ADMIN` can approve/hold/pay.**

### Q9 — Payout provider
RazorpayX Payouts (same vendor, different product, different KYC) vs. manual bank transfer with admin "mark-paid"? Default: **ship with manual mark-paid; add RazorpayX in a follow-up when the account is live.**

### Q10 — Combined-method formula
When method = `COMBINED`, how do referral-slab-% and income-slab-% combine? Options:
- **A (recommended):** Multiply the two rates: e.g. `20% × 15% = 3%`. Keeps commission bounded.
- **B:** Max of the two.
- **C:** Weighted average with admin-set weights.
- **D:** Add (FRD explicitly says *"Do not add commission percentages together unless explicitly configured"* — so this requires explicit opt-in).

---

## 10. Testing plan

Scoped, isolated unit + integration tests, mirroring the brief's §7:

Commission engine (unit):
- First / third / tenth successful referral trips the slab change.
- Slab publish mid-flight: old entries keep old version; new entries use new version.
- Interest-income slab math: ₹1, ₹1000, ₹1001, ₹10000, ₹10001 boundary cases.
- Combined method under each combine formula.
- Partial interest collection (₹1,000 agreed, ₹250 collected → ₹50 commission at 20%).
- Principal-only payment produces **no** commission entry.
- Failed payment produces no entry; reversed payment produces a negative entry.
- Duplicate webhook: second firing is a no-op (both at payment-service and commission-engine layers).
- Admin config change outside effective window is rejected.

Membership (unit + integration):
- First-100 concurrency: 10 parallel enrollments with threshold=5 produce sequences 1..5 and the rest Phase 2.
- Membership payment generates a reward only when `verification_status=APPROVED`.
- Refund of membership payment reverses the reward (status `REVERSED`).

Payout (integration):
- Batch build filters to `APPROVED` only; execution marks `PAID`; failed execution stays `PROCESSING` with `failure_reason`.

Authorization (integration):
- Non-finance admins get 403 on finance mutations.
- Customer A cannot fetch customer B's commission ledger.

Spec names mirror what's already in the codebase: `commission.service.spec.ts`, `commission-engine.spec.ts`, `membership.service.spec.ts`, `commission-payouts.service.spec.ts`, plus `payments.integration.spec.ts` updated with commission assertions.

---

## 11. Execution phases (post-approval)

Per the brief's §10 — we work through these sequentially and report at each phase boundary.

1. **Phase 1 — Schema & migrations.** Add tables, enums, seed ledgers + default policies, `FINANCE_ADMIN` role. No code consuming the new tables yet. Run `pnpm db:migrate`, run existing test suite, confirm nothing regresses.
2. **Phase 2 — Commission engine + unit tests.** Pure functions that take facts and return entries, exhaustive tests. No wiring into payments yet.
3. **Phase 3 — Payment reconciliation hook.** Wire the engine into `settleSuccessfulPayment` behind a `commission.enabled` SystemSetting flag. Add integration tests with Razorpay mock.
4. **Phase 4 — Admin APIs + screens.** Dashboard, config, ledger, approvals, payouts, reports, history. Role guards.
5. **Phase 5 — Customer APIs + mobile screens.** `/commissions/me/*` endpoints, mobile earnings stack, referral-screen performance section.
6. **Phase 6 — Membership phase + rewards.** Phase 1 threshold, enrollment approvals, reward engine, admin screens.
7. **Phase 7 — Tests + typecheck + fixes.** `pnpm typecheck` across workspaces, `pnpm test` in backend, Playwright smoke run for admin screens if time permits.
8. **Phase 8 — Final report** with migration steps, rollout order (flag off → seed → turn flag on per environment), rollback plan (flag off + manual `UPDATE commission_entries SET payout_status='ON_HOLD'`).

---

## 12. What this document deliberately does **not** do

- Does not change any existing application code. Audit only.
- Does not propose UI copy — that comes with the screens in Phase 4/5.
- Does not pick numbers for slabs. The ones in the brief (`1–2 → 10%`, …) are used for seed defaults only; admin can override on day one.
- Does not touch loans, KYC, eligibility, auth, or existing referral logic.
- Does not introduce a new framework, state manager, or payment provider.

---

**Next step from you:** answer the 10 questions in §9 (or at least Q1–Q4, Q6, Q7 — the ones that directly shape schema and engine behavior). Once those are decided I will begin Phase 1.
