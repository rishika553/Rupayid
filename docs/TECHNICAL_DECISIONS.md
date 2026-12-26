# Technical decisions — RupayAid

Locked-in architectural choices. Do not change these without explicit approval from the project owner.

## Locked stack

| Area | Choice | Why |
|---|---|---|
| Package manager | pnpm 8.15.0, workspaces | Monorepo with shared `types`, `ui`, `config`. |
| Node | >= 20 | Pinned in `package.json` engines; also pinned in Render build (`2fc64fc`). |
| Backend framework | NestJS 10 | Module-per-domain fits lending domain subdomains cleanly. |
| ORM | Prisma 5 | Type-safe client shared across modules; migrations track schema evolution. |
| Database | PostgreSQL (Neon) | Serverless, scales to zero; financial integrity via transactions. |
| Frontend framework | Next.js 14 App Router | Server components for data fetching; one framework for both customer and admin portals. |
| Mobile | Expo + expo-router + RN 0.88 | Shared TypeScript types with web via `@rupayaid/types`. |
| Styling | Tailwind + Radix UI | Headless primitives; design system lives in `packages/ui`. |
| Forms | react-hook-form + zod | Schema-first validation shared with backend DTOs where possible. |
| State / data | TanStack Query | Caching + optimistic updates; avoids hand-rolled fetchers. |
| Auth | JWT access + rotating refresh via `Session` table | Stateless API; refresh rotation reduces token-theft blast radius. |
| File storage | Cloudflare R2 (S3-compatible) | KYC documents; cheaper egress than S3. |
| Payments | Razorpay | India-native repayment rails; webhooks logged to `PaymentWebhookEvent`. |
| SMS | Digimiles (DLT-compliant) | Required by Indian TRAI DLT rules. |
| Email | Resend | Simple API; dev-friendly. |
| Queues | BullMQ on Redis | Background jobs (notifications, disbursement workers). |
| Rate limiting | Redis-backed with in-memory fallback | Works without Redis in dev; falls back gracefully. |
| Marketing site | Separate Next.js project in `landing_pagee/`, not in workspace | Independent deploy cadence; can't risk breaking landing when frontend releases. |

## Non-negotiables

1. **Customer auth stays email/password + Google.** Mobile number is collected in KYC, not at signup. Do not re-shape this without approval — the `User` model and seed assume it.
2. **Admin login is separate** at `/admin` with username/password. Do not merge into customer auth.
3. **Prisma migrations are append-only.** Never edit an applied migration; add a new one.
4. **Shared types live in `packages/types`.** Duplicated types across frontend and mobile are a bug.
5. **Backend API versioned under `/api/v1`.** Admin under `/api/admin`. New versions require a separate prefix, not an in-place break.
6. **No real `.env` in Git.** Env catalogue in `packages/docs/ENV.md` is authoritative.
7. **Landing site is standalone.** Install with `--ignore-workspace`; do not fold it into the workspace.

8. **Never write `ledgers.currentBalance`.** A database trigger refuses it. Balances are credits minus debits over the append-only `ledger_entries` (2026-12-26).

## Decisions that have cost

- **Render free tier** — API sleeps when idle; cold starts up to ~1min. Documented tradeoff for cost.
- **Redis optional** — simplifies dev, but production without Redis means per-instance rate limits.
- **No E2E test gate in CI** — `ci.yml` test block is commented out. Gate is intentionally off; re-enabling requires fixing failing tests first.

## Things that look flexible but aren't

- **Nest module layout (`backend/src/modules/*`).** Many modules reference each other via `PrismaService` and shared DTOs; splitting into separate packages would churn too many imports.
- **`User` → `CustomerProfile` split.** Keeps staff (`AdminUser`) separate from customers. Do not collapse.
- **Double-entry `Ledger` + `LedgerEntry`.** Financial source of truth. Any new money movement must post ledger entries.

## 2026-11-09 — Stage 2 slice 4: `node-linker=isolated` single source of truth
What: Root `.npmrc` sets `node-linker=isolated` for pnpm 8. Removed the now-redundant `npm_config_node_linker: isolated` env override from the CI `build` job. **Retained** the identical override in `frontend/vercel.json`'s `installCommand`.
Why retained (Vercel): the Root Directory for the Vercel project is `frontend/`; the install command uses `cd .. && … pnpm install` to reach the repo root, where `.npmrc` is accessible, so the override is in principle redundant. But a Vercel deploy cannot be reproduced from a local shell — if the root `.npmrc` were ever missed on that platform (e.g. a future change to Root Directory that drops the `cd ..`), the override is the last line of defence keeping Next.js on a single React instance. Belt-and-suspenders until a deploy-time verification is in place.

## 2026-11-09 — Stage 2 slice 4: KYC previews stay on native `<img>`
What: `kyc-documents-panel.tsx` keeps two `<img>` elements with inline `eslint-disable-next-line @next/next/no-img-element`.
Why: (1) the pre-upload preview uses a `blob:` object URL that `next/image` cannot optimise and must never leave the browser; (2) the document preview uses a short-lived SIGNED Cloudflare R2 URL for a private KYC document — routing it through `next/image` would proxy via `/_next/image?url=…` on Vercel, which caches responses behind a public, non-expiring path and would leak private documents. Any change here needs a privacy review.

## When adding a decision

Append a short section here with: what, why, date, who approved. Example:

```
## 2026-11-09 — Example decision
What: Switched from X to Y.
Why: One-sentence rationale.
Approved by: <name>.
```

## 2026-12-10 — Referral commission & membership rewards program

**What:** Added an interest-based referral commission system and a membership-enrollment reward system, with a versioned policy model, append-only `commission_entries`, Phase 1/2 membership state machine, and admin-side approval & payout flows.

**Why:** Per the FRD the business wants to incentivise referrals with a share of the interest collected from referred customers (not a flat reward), plus a ₹365/year membership program whose first 100 enrollments are free (Phase 1) then become paid (Phase 2).

**Decisions locked (plan §9):**
1. New policy slabs apply forward-only; `policy_version` is snapshotted on every commission entry.
2. Interest slab lookup uses the referee's **cumulative lifetime interest** across all their loans.
3. Commission % is evaluated **at the moment interest is collected** against the ACTIVE policy and the current referral count. Not locked at funding or at referral.
4. "Qualifying referral" = `Referral.status ∈ {ACCEPTED, CONVERTED}` AND referee has a `LoanApplication` in `{DISBURSED, ACTIVE, CLOSED}`.
5. No minimum payout amount; admin builds batches manually.
6. Clawback for refunded interest: debit against the referrer's next accrual (negative `commission_entries` row, `payoutStatus=REVERSED`).
7. First-100 counting rule: only `MembershipEnrollment` rows with `verificationStatus=APPROVED`, ordered by `approved_at`.
8. Separate `FINANCE_ADMIN` role for commission mutations. Plain `ADMIN` is view-only on commission.
9. Payouts: manual `mark-paid` at launch. RazorpayX Payouts deferred to a follow-up once account is live.
10. `COMBINED` method default formula: `MULTIPLY` — `effective_bps = round(referral_bps × income_bps / 10000)`.

**Non-obvious invariants:**
- All money is `Prisma.Decimal`. Percentages are stored as integer **basis points** (10% = 1000). Commission is always rounded `ROUND_DOWN` to 2dp — never over-credit.
- Commission generation is **inside the same transaction** as `Repayment.create`, keyed by `commission_entries.idempotencyKey = payment.id` (`UNIQUE`). A webhook replay cannot double-credit.
- `SystemSetting` key `commission.enabled` is the master kill switch. Default `false`. Reading happens inside the settlement transaction so a toggle takes effect on the next webhook.
- Phase 1 sequence assignment uses `SELECT max() + 1` inside the approval transaction plus the `UNIQUE(phase, phase1Sequence)` constraint as backstop against races.
- Membership reward is idempotent via `idempotencyKey = enrollment.payment_id`; rewards only generate on admin approval, never on payment alone.

**Approved by:** user (session of 2026-12-10, in response to the 10-question decision block).


## 2026-12-22 — Referral rewards and funds caps live in `SystemSetting`
- `referral.milestones` (count → ₹ reward) and `referral.funds_tiers` (min referrals → max funds) are JSON `SystemSetting` rows. Missing or invalid values fall back to the defaults in code (2k/5k/8k; 10k/25k/50k/1L), so a bad row can never block requests.
- Admins edit both only through `PATCH /api/admin/referrals/settings`, which validates (tiers must start at 0, no duplicate counts, positive amounts) and writes the old and new values to the audit log in the same transaction. The customer-side `/config` endpoint is not used for this.
- The backend is the source of truth for the cap. Web and mobile read `tiers` from `/eligibility/funds-limit`; their local tables are only a loading placeholder.
- A referral is "successful" only for code signups whose referee has approved KYC, a successful disbursement and a PAID installment, and is not banned/suspended/deleted. Contact referrals marked CONVERTED by staff never count toward rewards or milestones.
- Referral rewards stay admin-credited (manual). There is no auto-debit of EMIs; customers start every payment.

## 2026-12-22 — Funds settings: interest % is a default, approval is final
- Product `baseInterestRate` is a **flat annual rate**. It produces the customer estimate and pre-fills the admin approval; the admin can override the interest amount at approval (earlier rule: "admin decides interest at approval"). Formula: principal × rate × period, period = months/12, weeks×7/365 or days/365.
- Approved terms are snapshotted on the application and the schedule is built from the snapshot, so later product or tier edits never change approved requests. Drafts are re-validated against current settings at submit.
- Available durations live in `LoanProduct.tenureOptionsConfig` as `{ MONTHLY|WEEKLY|DAILY: number[] }`; an absent key means any count within min..max. Customers pick frequency + duration at request time.
- Funds-limit tiers count successful referrals only (`countSuccessfulReferrals`), the same definition as reward milestones. A ₹0 tier is valid and blocks requests.

## 2026-12-22 — Referral rewards and funds limits are separate rules
- Reward eligibility uses admin-editable `referral.success_conditions`; funds limits use the fixed `FUNDS_SUCCESS_CONDITIONS` (KYC + funds received + first EMI) and ignore whether a reward was credited. Changing one can never move the other.
- `referral.reward_per_referral` is a suggestion that pre-fills the admin credit; the credited amount is stored on the referral row, so later edits don't change past credits.
- Supersedes the 2026-12-22 note that milestones and funds tiers share one "successful" definition.

## Referral funds limit counts KYC-approved referrals (2026-12-23)

Owner decision. The funds limit (`referral.funds_tiers`, default 0 → ₹0, 1 → ₹10k, 2 → ₹15k, 3+ → ₹20k) counts a referral once the friend signed up with the code and the friend's KYC is APPROVED (`FUNDS_SUCCESS_CONDITIONS`). It must not require the friend to have received funds: with 0 referrals locked at ₹0, that rule would make funds unreachable for everyone. Reward conditions (`referral.success_conditions`) are independent and default to KYC + funds received + first EMI paid (`DEFAULT_REWARD_SUCCESS_CONDITIONS`).

## Customers never see the pre-approval cost estimate (2026-12-23)

`costBreakdown` is still computed and stored in loan metadata, but customer views return `null`. Customers see interest/total only from the approved snapshot (repayment preview) after RupayAid approves.

## Admin session length (2026-12-23)

Admin tokens have no refresh flow, so their lifetime is `ADMIN_JWT_EXPIRES_IN` (falls back to `JWT_EXPIRES_IN`, 15m). Set `ADMIN_JWT_EXPIRES_IN=12h` per environment. When it expires, the admin login returns to the `next` page.

## Funds need a referral code at sign-up (2026-12-24)

Owner decision. Accounts created after `20261224180000_testing_report_updates` without a code can never request funds; a code can only be added while signing up. Older accounts keep `referral.funds_tiers`. Supersedes the default limits of 2026-12-23 for new accounts; "successful" still means the friend's KYC is approved.

## Sensitive numbers are encrypted in the application (2026-12-24)

PAN, Aadhaar, bank account numbers and push tokens use AES-256-GCM with `KYC_ENCRYPTION_KEY`, with no fallback key. Losing or changing the key makes stored numbers unreadable. `kyc_submission_history` is append-only, so old plain-text account numbers inside it stay as they are.

## Bank verification is a recorded human check (2026-12-24)

No bank verification service is integrated. A finance admin records the method and reference; changing the bank details clears it, and no payout can start without it. KYC approval alone no longer counts as bank verification.

## FCM without a Firebase SDK (2026-12-24)

The backend calls the FCM HTTP v1 API directly, so there is no new backend dependency. Push follows the existing notification outbox. Android only: iOS would return an Apple token, which FCM cannot use without the Firebase iOS SDK.
