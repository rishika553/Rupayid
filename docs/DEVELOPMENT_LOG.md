# Development log — RupayAid

Append-only. Newest entries at the top. One entry per substantial task.

Template:

```




## 2026-12-26 — GitHub checks (CI)

A clean install on Node 20 failed four ways that a laptop with leftover packages hid: mobile imported `expo-modules-core` without declaring it (now imported from `expo`); jsdom 31 needs Node 22, so CI now uses 22.22.2; a rejected local KYC upload could leave an empty file (fix taken from `fix/ci-runtime-upload-cleanup`); two mobile tests passed the 5s limit on a cold start (now 30s).

**Verified by:** the CI steps on a clean copy, on Windows. **Not verified:** GitHub Linux runners.

## 2026-12-26 — EMI payments and loan closing

1. **EMI payments failed to settle.** `PaymentsService` wrote `ledgers.currentBalance`, which the `trg_deny_ledger_balance_update` trigger refuses, so the whole settlement rolled back with a 500. The write is gone (also in `LedgerService.createEntry`); `LedgerService` now works balances out from `ledger_entries`. No migration.
2. **Loans never closed.** Settling the last installment now moves the loan ACTIVE → CLOSED in the same transaction, with a state event and an audit entry. Defaulted or written-off installments keep it open.

**Tests:** api 358, web 52, mobile 65; typecheck, api lint and api build clean. The payment test mock now refuses balance writes like the real trigger. **Verified by:** a throwaway local Postgres with all 18 migrations and the trigger on: every EMI paid by signed webhook, repeated and simultaneous messages, loan closed once, new request accepted. **Not verified:** a real Razorpay payment.

## 2026-12-24 — 24 December testing report

1. **KYC:** full PAN, Aadhaar and account numbers are stored encrypted (`KYC_ENCRYPTION_KEY`) and shown in full on the admin KYC page; each view is audited. Customers only ever get the last 4. Submitting now needs a full PAN or Aadhaar number.
2. **Funds limit:** new accounts with a referral code start at ₹10,000, +₹5,000 per KYC-approved referral (`referral.funds_rule`, editable in Referral settings). New accounts without a code cannot request funds. Accounts from before the migration keep their old tiers (`users.legacy_funds_rule`).
3. **Sign-up:** last name optional. Google goes through `POST /auth/google/preview`; new customers confirm their name and add a referral code before the account is created.
4. **Funds requests:** result screen, five-stage tracker, limit on the home screen, clearer empty states (web + mobile).
5. **Referrals:** real names, mobile numbers, stages and rewards. This reverses the "Friend N" decision of 2026-12-23.
6. **NEFT payout:** beneficiary comes from the approved KYC, masked until a finance admin reveals it; needs a recorded bank check, the approved amount and a confirmation; one live payout per application. Marking a payout sent or failed also asks first.
7. **Admin alerts** name the customer and amount. **Push:** FCM for the Android app (`device_tokens`, `POST /notifications/devices`, `expo-notifications`).
8. `scripts/encrypt-legacy-accounts.cjs` encrypts older plain-text account numbers (dry run by default). Not run on Neon.

**Database:** `20261224180000_testing_report_updates` applied to Neon with the owner's approval.
**Tests:** api 350, web 52, mobile 65 (+34 node tests); typecheck, lint, web build and Android JS bundle clean. **Verified by:** 53 end-to-end checks against a local Postgres with stand-ins for Google and Firebase, and web/admin screens viewed in a browser. **Not verified:** the mobile app on a phone, real Google sign-in, real push delivery.

## 2026-12-23 — Remaining requirements (referral funds limit, KYC, funds display, admin refresh, referral screen, My Funds)

1. **Referral funds limit restored.** Default tiers 0 → ₹0, 1 → ₹10,000, 2 → ₹15,000, 3+ → ₹20,000 (`referral.funds_tiers`, editable in Admin → Referral settings → "Funds limit by successful referrals"). Enforced on create, draft update and submit (`LoansService.assertReferralLimit`) and in eligibility/`funds-limit`. A referral counts for the limit once the friend's KYC is approved (owner decision); reward conditions stay separate and still default to KYC + funds + first EMI.
2. **KYC message.** New `kyc/kyc-funds-gate.ts` with the owner's wording; used by the submit/create guard, eligibility and `funds-limit` (now returns `kycReady`, `kycStatus`, `maxAmount`, `nextTier`, `tiers`). Web + mobile show it instead of "Not eligible", with Complete KYC / View KYC status.
3. **No estimate before approval.** Customer API views return `costBreakdown: null` (estimate kept in metadata for staff). Web + mobile funds detail show only request details + "Pending review" until the approved terms exist. Tracking timeline now exposes only rejection reasons.
4. **Bank details mandatory in KYC** (holder name, account number, IFSC, bank name, Savings/Current) on web, mobile and `KycService.assertReadyToSubmit`.
5. **Admin refresh.** Admin sessions were 15 min (inheriting `JWT_EXPIRES_IN`) with no refresh token, so refresh logged admins out and login sent them to the dashboard. Login now returns to `?next=` page; `ADMIN_JWT_EXPIRES_IN=12h` added to local `backend/.env`, `.env.example` and ENV.md (must also be set on Render).
6. **Live settings.** Milestone and funds-limit queries refetch on mount/focus and every 30 s (web + mobile).
7. **Referral screen.** Removed mobile manual refer form and referral history; sign-ups shown as "Friend N" without names on web + mobile.
8. **My Funds.** Mobile: one "Your funds" list, empty-state title "Funds", no "Your applications"/"View All"; removed mobile `loans/applications`, `loans/apply/[productId]`, profile "My requests", dashboard "Browse Products" (now "Request now →"). Web: removed unreachable `loans/applications`, `loans/apply/[productId]`, `loan-apply-wizard`, `loan-cost-summary`.
9. **Address line 2** removed from web + mobile KYC forms (column kept; existing values untouched).

**Tests:** api typecheck + lint clean, 330/330; web typecheck + lint clean, 46/46; mobile typecheck + lint clean, 51/51. **Verified by:** typecheck + tests; not exercised in a running app.

## 2026-12-23 — Rupay-Aid logo on web and mobile

- Owner-supplied logo PNGs added: `frontend/public/brand/` (horizontal colour/white, icon colour/white, stacked) and `mobile/assets/brand/`.
- Web: `components/brand/logo.tsx` now renders the horizontal logo (icon only when the sidebar is collapsed); landing header/footer (white version) and phone mockup use it; logo added above the login, forgot-password and reset-password cards; `src/app/icon.png` (favicon) and `apple-icon.png` added.
- Mobile: header brand and the four auth screens show the logo image; `icon.png` (1024, icon on white), `adaptive-icon.png` (1024, transparent, safe-zone padded) and `splash.png` (stacked logo) replaced the 64×64 placeholders; adaptive icon + splash background changed from #0866D9 to #FFFFFF so the colour logo is visible.
- Icons were generated by upscaling the supplied 501px icon with System.Drawing; a 1024px+ or SVG source would be sharper.

**Tests:** web typecheck + lint clean, web 44/44; mobile typecheck + lint clean, mobile 52/52. **Verified by:** typecheck + tests and visual check of the generated icon; not exercised in a running app or device build.

## 2026-12-22 — Customer request: Monthly / Weekly / Days on every product

- Customer funds request (web + mobile) always offers Monthly EMI, Weekly EMI and Days (ONE_TIME: one payment of funds + interest after N days); the duration field reads "Number of days" for Days.
- Backend `LoansService.allowedFrequencies` now returns MONTHLY, WEEKLY, ONE_TIME for every product (DAILY EMIs are no longer requestable). The product tenure range still applies to monthly/weekly requests; Days stays 1–365.
- Owner asked to keep the tenure range on customer requests.

**Tests:** web/mobile/api typecheck + lint clean; web 44/44; api 320/320; mobile 52/52 (redesign + referral suites timed out under load in the full run, both pass when re-run alone). **Verified by:** typecheck + tests; not exercised in a running app.

## 2026-12-22 — Admin approval: no product limits, Monthly / Weekly / Days

- Admin funds review: removed the product installment range ("This product only allows 3–6 installments") and the product's enabled-frequency filter. The admin picks Monthly, Weekly or Days; Days (ONE_TIME) asks for the number of days and means one payment of funds + interest.
- Backend `assertApprovalWithinProduct` now only checks a whole count of 1–365 and non-negative interest; product tenure range and allowed frequencies are no longer enforced at approval (they still apply to customer requests).
- Updated `loan-approve-guard.spec.ts` to match.

**Tests:** web typecheck + lint clean, web 44/44; api typecheck + lint clean, api 320/320. **Verified by:** typecheck + tests; not exercised in a running app.

## YYYY-MM-DD — <short title>
**Did:** what changed, in one or two sentences.
**Files:** key files touched.
**Tests:** what was run (lint / typecheck / unit / e2e / manual). Note failures honestly.
**Remaining:** follow-ups.
**Verified by:** code read / app run / test output.
```

---

## 2026-12-22 — Owner changes: remove Funds page and referral cap, admin "Funds" wording, interest % at approval
**Did (per owner instructions):**
- Removed the admin **Funds settings** page (/admin/funds, /admin/products redirect) and its menu entry.
- Removed the **referral-based funds cap** everywhere: backend create/update/submit no longer check it; eligibility amount = product maximum; `GET /eligibility/funds-limit` now returns only `referralCount`, `canRequestFunds`, `activeLoan`, `reason` (one-active-request rule kept). Tier cards and "You can request up to" texts removed from web + mobile; `referral-tiers` helpers deleted in the apps. Only the product min/max limits the amount.
- Admin panel renamed **Loans → Funds** (menu, list, detail, dashboard, empty states). URLs unchanged.
- Admin approval: one **Interest (%)** field. Interest = approved amount × % (flat, whole repayment); the form shows interest, total and EMI split and sends them as the approved terms. Removed the separate interest-amount / rate fields and **"Send to customer for acceptance"**. Approve is disabled until amount, installments and % are valid.
- Customer request forms no longer show a pre-approval estimate (it used a product rate admins can no longer edit); they say interest and EMI are set at approval. Approved terms continue to show on the funds detail screen.

**Tests:** web typecheck + lint clean, web 44/44, mobile typecheck + lint clean, mobile 52/52, api lint clean, api 321/321. **Verified by:** typecheck + tests; not exercised in a running app.

---

## 2026-12-22 — Wallet, profile, notifications, state/city, referral URL, one-time repayment
**Did:**
- **Migration `20261222140000_one_time_repayment_and_notification_prefs`** (additive, applied to Neon): `RepaymentFrequency.ONE_TIME`, `users.notification_preferences` JSONB.
- **One-time repayment:** pay funds + interest once after N days (1–365). Interest = principal × annual rate × days/365; single installment due on day N. Available in product settings, customer request, admin approval and schedule. Approval snapshot now stores the duration (days for ONE_TIME).
- **Wallet** (`GET /referrals/wallet`, mobile Wallet tab): available balance = credited referral rewards + approved commission + approved membership rewards; pending (accrued/on-hold) shown separately; paid-to-bank total; bank account from KYC with verified status; merged transaction history. No self-service withdrawal exists; payouts remain admin commission payouts.
- **Profile (mobile):** KYC Verified badge, separate KYC details and Bank account sections, KYC status link, notification history entry with unread count, SMS/email preferences per category.
- **Notifications:** staff notifications (new customer, KYC submitted/reviewed, new referral, referral ready to credit, funds request, EMI paid, payment failed) stored as INAPP rows prefixed `STAFF_`, one per active admin, deduped; admin bell with unread count, mark read/all, links. New customer events: referral successful, reward credited, commission paid, EMI overdue (daily cron). **Fixed: KYC approve/reject never notified the customer.** Preferences skip SMS/email per category; in-app always on. Customer lists exclude staff rows. Lists refresh every 30 s (web, mobile, admin). Mobile notifications screen restored and opens the relevant page; web list has Open links.
- **State/city:** 28 states + 8 UTs with common cities (`india-locations.ts`, copies in backend/web/mobile). Dependent dropdowns in web KYC + profile and mobile KYC + profile (searchable on mobile); backend DTO validators reject unknown states and cities outside the chosen state.
- **Referral link:** default share URL was `rupayaid.com`, which is a separate WordPress site (`/login` → `wp-login.php`). Now `https://rupayaidwebappp.vercel.app` (verified `/login` 200), overridable with `EXPO_PUBLIC_SHARE_URL`. Web uses its own origin.

**Tests:** api typecheck ✅ lint ✅ jest 46 suites · 321 ✅; web typecheck ✅ lint ✅ vitest 44 ✅; mobile typecheck ✅ lint ✅ jest 52 ✅.

**Remaining:** logo / app icon / splash need image files from the business. Push notifications not built (in-app + existing email/SMS only). Legacy free-text state/city values must be re-selected on next edit. Not exercised in a running app; backend dev server must be restarted for the regenerated Prisma client.

**Verified by:** test output + typecheck; production URL checked with curl.

---

## 2026-12-22 — Admin Referral settings: reward per referral, milestones, success conditions
**Did:**
- New admin page **Referral settings** (/admin/referral-settings, own nav entry): reward per successful referral (`referral.reward_per_referral`, optional), milestone targets and rewards, and the conditions for a referral to earn a reward (`referral.success_conditions`: KYC approved / funds received / first EMI paid, each on or off). Milestone editor moved here from the Referrals page. Every change is audited (before → after).
- Credit dialog pre-fills the configured per-referral reward (still editable). Eligibility check, admin "ready to credit" queue, customer reward states and milestone progress follow the admin conditions.
- **Separation:** funds limits use a fixed rule (`FUNDS_SUCCESS_CONDITIONS`) and no longer count credited rewards, so editing reward conditions or crediting a reward cannot change anyone's funds limit. Each setting is its own key; saving one never writes another (tested).
- Customer app: mobile home milestones card and Referrals screen, and the web Referrals page, show the per-referral reward, milestones and a sentence built from the current conditions.
- Duplicate payouts: unchanged guarded single credit per referral (one referral per referee, `paidAt` guard).

**Tests:** api jest 45 suites · 310 ✅ lint ✅; web typecheck ✅ lint ✅ vitest 43 ✅ (new settings page tests); mobile typecheck ✅ lint ✅ jest 51 ✅.

**Remaining:** milestone rewards are displayed targets; there is no separate payout flow for milestone bonuses (see open question). Not exercised in a running app.

**Verified by:** test output + typecheck.

---

## 2026-12-22 — Admin Funds section, referral-based limits, request quote
**Did:**
- Admin portal: new **Funds** section (/admin/funds; /admin/products redirects). Edits referral-based funds limits (any amount, ₹0 allowed) and per product: min/max request, interest % per year (flat), repayment frequencies, min/max installments, available durations per frequency, with a live interest/total/EMI example. Referrals page keeps only reward milestones.
- Product setting changes are written to the audit log (before → after). Approved requests are unaffected: their amount, interest and schedule come from the approval snapshot.
- Funds limit now counts **successful** referrals (credited, or referee with approved KYC + successful disbursement + a PAID EMI; banned/suspended/deleted excluded) in the request cap, eligibility and /eligibility/funds-limit. Previously it counted every code signup. A ₹0 tier blocks requests with a clear reason.
- Customer request (web + mobile): choose frequency (if the product allows more than one) and a duration from the admin's list; live estimate of interest, total and EMI. Backend validates frequency, duration list, amount range and referral cap on create, update and submit; the quote stores EMI, count and frequency. DTO tenure cap raised 60 → 365 to match products.
- Interest estimate: principal × annual rate × period (months/12, weeks×7/365, days/365), identical to the old monthly formula. The admin approval form is pre-filled with the customer's quoted interest and frequency; the admin can still change it.
- Removed the purpose-of-loan field from the mobile form (the earlier note saying mobile never had it was wrong).

**Tests:** api typecheck ✅ lint ✅ jest 45 suites · 307 ✅; web typecheck ✅ lint ✅ (0 warnings) vitest 41 ✅; mobile typecheck ✅ lint ✅ jest 51 ✅.

**Remaining:** Not exercised in a running app. Business sign-off needed on counting only successful referrals for the limit (existing customers with signups but no successful referrals drop to the 0-referral limit).

**Verified by:** test output + typecheck.

---

## 2026-12-22 — My Funds audit: admin-configurable limits, purpose field, paid/history
**Did:**
- Funds caps by referral count are now admin-configurable (`SystemSetting` `referral.funds_tiers`, defaults unchanged). Backend cap check, eligibility, commission summary and `GET /eligibility/funds-limit` (new additive `tiers`) all read it; web + mobile use the server table instead of a local copy.
- Admin portal → Referrals: new "Rewards & funds limits" card edits reward milestones and funds tiers via `GET/PATCH /api/admin/referrals/settings`; validated server-side, previous values written to the audit log (`SETTING_CHANGED`).
- Removed "Purpose of loan" from the web request form (backend field stays optional; mobile never had it).
- Fees legal text no longer mentions a processing fee; platform/verification fee disclosure kept.
- Web funds detail shows the interest **amount** (not product rate %), plus Funds wording and "Pay EMI". Mobile funds detail adds "Paid so far", "Remaining balance" and payment history with a link to all payments.
- Verified, no change needed: no auto-debit anywhere (only notification crons), outstanding recomputed from the schedule after each verified payment, KYC gate unchanged.

**Tests:** api typecheck ✅ lint ✅ jest 45 suites · 301 ✅; web typecheck ✅ lint ✅ (1 pre-existing warning) vitest 41 ✅; mobile typecheck ✅ lint ✅ jest 51 ✅.

**Remaining:** platform ₹365 / verification ₹999 fee text needs company confirmation. Not exercised in a running app.

**Verified by:** test output + typecheck.

---

## 2026-12-22 — Mobile 5-tab nav, Funds wording, home milestones, referrals screen rewards
**Did:**
- Mobile bottom nav is now Home · Referrals · My Funds · Wallet · Profile; Alerts screen removed. Customer copy says "Funds" / "Request for Funds" on web + mobile (routes and types unchanged).
- `GET /referrals/milestones` — reward milestones from `SystemSetting` `referral.milestones` (defaults 1→₹2,000, 2→₹5,000, 3→₹8,000); shown on the mobile home screen.
- Referral reward states computed server-side per code signup: CREDITED (admin paid), APPROVED (KYC + disbursement + first EMI met, awaiting credit), PENDING, INVALID (referee banned/suspended/deleted). `GET /referrals/statistics` and `GET /referrals/me` gained additive fields (`totalReferrals`, `signups`, `successful`, `rewards`, per-row `rewardState`/`rewardAmount`).
- Milestone count fixed: it no longer counts contact referrals an admin marked CONVERTED; only successful code signups count.
- Banned/suspended/deleted referees can no longer be credited (eligibility check + admin pending-credit queue).
- Mobile referrals screen: shares the invite link (`https://rupayaid.com/login?ref=CODE`, override with `EXPO_PUBLIC_SHARE_URL`) via WhatsApp and the share sheet, shows total/pending/successful, a rewards card, and readable signup states. Register screen pre-fills `ref`.

**Tests:** api typecheck ✅ lint ✅ jest 44 suites · 288 ✅; mobile typecheck ✅ lint ✅ jest 7 suites · 51 ✅ (stale nav/share/summary tests updated to the new requirements); web typecheck ✅.

**Remaining:** the Android app link only claims `/reset-password`, so a shared `https://` invite opens the website, not the app (the web signup applies the code). Not verified on a device.

**Verified by:** test output + typecheck; not exercised in a running app.

---

## 2026-12-22 — Frequency-aware tenure labels, product repayment gate, tenure-options JSON editor
**Did:**
- Frequency-aware tenure labels across customer + admin screens. New `formatInstallments(count, frequency?)` in `frontend/src/lib/format.ts` and `mobile/src/lib/format.ts`. Dashboard/applications/track/cost-summary and admin loan detail all render "N weeks / days / months" based on `repaymentFrequency` instead of a hard-coded "months".
- Backend propagates `repaymentFrequency` on the dashboard `activeLoan` payload and on `toTrackingView` so clients can label without a schema change.
- `isRepaymentEnabled=false` on a loan product now short-circuits `ensureRepaymentSchedule` — no auto schedule rows are created at disbursement for such products.
- Admin products page gains a `tenureOptionsConfig` JSON editor (frequency → allowed installment counts) with inline validation; empty text clears the config.

**Files:** `frontend/src/lib/{format.ts,types.ts,admin-api-client.ts}`, `frontend/src/components/dashboard/dashboard-widgets.tsx`, `frontend/src/components/loans/{application-list.tsx,loan-cost-summary.tsx}`, `frontend/src/app/(app)/loans/page.tsx`, `frontend/src/app/admin/loans/[id]/page.tsx`, `frontend/src/app/admin/products/page.tsx`, `mobile/src/{types.ts,lib/format.ts}`, `mobile/app/(app)/loans/{index.tsx,[id].tsx}`, `backend/src/modules/{dashboard/dashboard.service.ts,loans/loans.service.ts}`.

**Tests:** api typecheck ✅ / web typecheck ✅ / mobile typecheck ✅ / jest 44 suites · 287 tests ✅.

**Remaining:** unapplied Neon migrations (`20261222120000_remove_processing_fee`, `20261222130000_funds_application_flow`) need `prisma migrate deploy` — awaiting user auth. Auto-trigger of referral eligibility on first EMI deliberately deferred — admin stays manual per business rule.

**Verified by:** typecheck across all three workspaces + full backend jest suite.

---

## 2026-11-09 — Stage 2 (slice 4): image optimisation + config cleanup
**Did:**
- `frontend/src/components/landing/landing-page.tsx`: two `<img>` (stories carousel line 167, community-lending background line 751) → `next/image` with `fill` + `sizes` (`"(min-width: 1024px) 60vw, 100vw"` and `"(min-width: 1024px) 50vw, 100vw"`). Both containers already provide the positioned ancestor `next/image fill` needs (motion.div `absolute inset-0` and `.lending-visual` has `position: relative` in globals.css). Carousel first slide gets `priority` for LCP. Class-based `object-cover` + opacity/mix-blend/transition classes retained.
- `frontend/src/components/kyc/kyc-documents-panel.tsx`: two `<img>` INTENTIONALLY kept with inline `eslint-disable-next-line @next/next/no-img-element` comments explaining why. Line 152 — pre-upload `blob:` object URL preview (never public). Line 193 — short-lived signed R2 URL for a private KYC document that must not be proxied through the next/image optimiser (would cache behind a public path on Vercel).
- `next.config.js` remotePatterns **unchanged** (`*.cloudflare.com`, `*.r2.cloudflarestorage.com`). Not needed by the two landing images (local), and we deliberately do NOT widen it to cover R2 signed URLs — see above.
- `.github/workflows/ci.yml` build job: removed the redundant `npm_config_node_linker: isolated` env override (root `.npmrc` sets it; install runs from repo root).
- `frontend/vercel.json`: retained the identical override in `installCommand`. Rationale in `docs/TECHNICAL_DECISIONS.md`.

**Files:** `frontend/src/components/landing/landing-page.tsx`, `frontend/src/components/kyc/kyc-documents-panel.tsx`, `.github/workflows/ci.yml`, `docs/PROJECT_STATUS.md`, `docs/TECHNICAL_DECISIONS.md`, `docs/DEVELOPMENT_LOG.md`.

**Tests:**
- Backend typecheck ✅ / lint ✅ (0 warnings) / tests ✅ 129/129 / build ✅
- Frontend typecheck ✅ / lint ✅ (**0 warnings**, was 4) / tests ✅ 20/20 / build ✅
- Mobile typecheck ✅ / lint ✅ (0 warnings) / tests ✅ 39/39
- Image privacy: confirmed only public local assets went to next/image.
- Linker consistency: `.npmrc=isolated` governs local, CI (after override removal), and Vercel (where `cd ..` lands on the same file).

**Remaining:** none from the Stage 2 baseline. All 23 lint warnings cleared across slices 3 + 4.
**Verified by:** Command output in this session. No commit, no push.

## 2026-11-09 — Stage 2 (slice 3): type safety + hook-dep cleanup
**Did:** Cleared every `@typescript-eslint/no-explicit-any` and every `react-hooks/exhaustive-deps` warning identified in the Stage 2 audit baseline. Behaviour preserved.

**`any` → typed (10 sites):**
Introduced `mobile/src/lib/error-message.ts` — `errorMessage(e: unknown, fallback: string)` that narrows via `instanceof Error`. Replaced 8× `catch (e: any) { ...e.message... }` with `catch (e) { ...errorMessage(e, fallback)... }` in `kyc/documents.tsx`, `kyc/index.tsx` (2), `kyc/review.tsx` (2), `profile.tsx`, `referral.tsx`, `repayments.tsx`. Replaced 2× `router.push('…' as any)` in `profile.tsx` with typed `router.push('/referral')` / `/legal` — the generated expo-router types already carry both routes.

**Hook deps (6 sites):**
- `frontend/src/components/loans/loan-apply-form.tsx`:
  - `products` now wrapped in `useMemo` keyed off `productsQuery.data`, so the `selectedProduct` useMemo and the eligibility useEffect no longer see a fresh array every render.
  - Draft-reset `useEffect` keeps its scalar-field deps (id + amountRequested + tenureMonths) with a one-line `eslint-disable-next-line` and a comment explaining why depending on the whole `existingDraft` object would wipe in-progress edits on every refetch.
  - Debounced eligibility `useEffect` similarly keeps `[selectedProduct?.id, watchedIncome, watchedEmployment]` with a comment — `evaluateEligibility` is a mutation hook whose ref is unstable, including it would hammer the API.
- `frontend/src/components/kyc/kyc-wizard.tsx`: dropped the unused `application.contact?.phoneNumber` dep from the summary-rows useMemo.
- `mobile/app/(app)/kyc/index.tsx`: added `router` to the `handleSaveStep` useCallback deps (expo-router's router is stable; safe addition). `form.reset` effect keeps `[application?.id]` with a comment.
- `mobile/app/(app)/profile.tsx`: `form.reset` effect keeps `[profile]` with a comment.
- `mobile/app/(app)/loans/apply/index.tsx`: `products` wrapped in `useMemo` — same fix as the web form.

**Files:** mobile — `src/lib/error-message.ts` (new), `app/(app)/{kyc/documents,kyc/index,kyc/review,profile,referral,repayments}.tsx`, `app/(app)/loans/apply/index.tsx`. Frontend — `src/components/loans/loan-apply-form.tsx`, `src/components/kyc/kyc-wizard.tsx`. Docs — `docs/PROJECT_STATUS.md`, `docs/DEVELOPMENT_LOG.md`.

**Warning count:** mobile 16 → **0**; web 7 → **4** (remaining are `<img>` suggestions — Stage 2 slice 4). Backend 0 → 0.

**Tests:** typecheck api ✅ / web ✅ / mobile ✅. lint api ✅ / web ✅ (4 warnings, all `<img>`) / mobile ✅ (0 warnings). Backend tests ✅ 129/129. Frontend tests ✅ 20/20. Mobile tests ✅ 39/39. Frontend build ✅. Backend build ✅.
**Verified by:** Command output in this session.

## 2026-11-09 — Stage 2 (slice 2): mobile test infra
**Did:** Installed Jest-based mobile test infra and wrote real unit tests against mobile's logic seams. Scaffolded Maestro flows for Android E2E. Added `mobile-tests` CI job.
- **Deps (dev):** `jest@^30`, `jest-expo@^58`, `@testing-library/react-native@^14`, `@types/jest@^30`.
- **Configs:** `mobile/jest.config.js` (pnpm-aware `transformIgnorePatterns`; `moduleNameMapper` pins `react`/`react/jsx-runtime` to real runtime because tsconfig `paths` re-points them at `@types/react` for TS types — fine for `tsc`, broken for Jest resolution), `mobile/jest.setup.js` (in-memory mocks for `expo-secure-store`, `expo-router`, `expo-linking`, `expo-web-browser`, `expo-document-picker`, `expo-image-picker`, `expo-file-system`, `@react-native-async-storage/async-storage`; sets `global.__DEV__`).
- **Scripts:** `test`, `test:watch`, `test:coverage`.
- **Real tests (39):**
  - `src/auth/secure-storage.test.ts` — readAuth returns null on partial store, clears on partial-write failure, handles SecureStore throwing.
  - `src/api/client.test.ts` — bearer header applied/omitted, 401 → refresh → retry with new token, invalid refresh → unauthorized() + no persist, missing refresh token → unauthorized without refresh attempt, error payload surfacing.
  - `src/lib/kyc-schema.test.ts` — phone regex, DOB adult check, pincode, PAN+Aadhaar, bank IFSC conditional, `kycPatchBody` trim/uppercase + last-four extraction.
  - `src/lib/loan-apply.test.ts` — product min/max enforcement, tenure clamp, `indicativeMonthly` math, `tenureChoices` fallback.
  - `src/lib/payment.test.ts` — Razorpay success/failure/dismissed/missing-signature parsing, throws when checkout details missing.
- **Maestro:** `mobile/maestro/flows/01-launch-and-login-screen.yaml` runnable; 02–05 marked `TODO_CREDENTIALS` with a README blocker note (no seeded Android QA account).
- **CI:** added `mobile-tests` job (`needs: lint-and-typecheck`) running `pnpm --filter @rupayaid/mobile test`. Maestro device E2E intentionally kept out until an emulator step is in place.

**Files:** `mobile/jest.config.js`, `mobile/jest.setup.js`, `mobile/package.json`, `mobile/src/{auth,api,lib}/*.test.ts` (5 files), `mobile/maestro/README.md` + 5 flow yamls, `.github/workflows/ci.yml`, `docs/PROJECT_STATUS.md`, `docs/DEVELOPMENT_LOG.md`, `pnpm-lock.yaml`.
**Tests:** api typecheck ✅, web typecheck ✅, mobile typecheck ✅. api lint ✅, web lint ✅ (7 pre-existing warnings), mobile lint ✅ (16 pre-existing warnings). Backend tests ✅ 129/129. Frontend tests ✅ 20/20. **Mobile tests ✅ 39/39 (new).** Frontend build ✅.
**Remaining blockers for full E2E:**
- Mobile QA account + backend fixture for Maestro flows 02–05.
- Android emulator + APK build step in CI before Maestro flows can run there.
**Verified by:** Command output in this session.

## 2026-11-09 — Stage 2 (slice 1): frontend test infra
**Did:** Added Vitest + Testing Library + Playwright scaffolding to the `frontend` workspace. Vitest config is pure-TS (no React plugin yet — none needed for current tests; plugin can be re-added when JSX enters the test suite). Two real unit-test files landed (`src/lib/format.test.ts`, `src/lib/kyc-schema.test.ts`, 20 tests). Playwright configured with 5 journey specs under `frontend/e2e/` (login, kyc-wizard, loan-apply, payments, admin-kyc) — all `test.describe.skip` with TODOs, awaiting seeded fixtures. `e2e/README.md` explains the gating.
**Files:**
- `frontend/package.json` — added `test`, `test:watch`, `test:e2e`, `test:e2e:install`; dev-deps: `vitest@^2`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `jsdom`, `@playwright/test`.
- `frontend/vitest.config.ts`, `frontend/vitest.setup.ts`, `frontend/playwright.config.ts`.
- `frontend/src/lib/format.test.ts`, `frontend/src/lib/kyc-schema.test.ts`.
- `frontend/e2e/{README.md,login.spec.ts,kyc-wizard.spec.ts,loan-apply.spec.ts,payments.spec.ts,admin-kyc.spec.ts}`.
- `frontend/tsconfig.json` — excluded `e2e/` from the Next typecheck (different runtime).
- `.github/workflows/ci.yml` — added `web-tests` job (`needs: lint-and-typecheck`) running `pnpm --filter @rupayaid/web test`.
**Tests:** Backend typecheck ✅, frontend typecheck ✅, mobile typecheck ✅. Backend lint ✅, frontend lint ✅ (7 pre-existing warnings), mobile lint ✅ (16 pre-existing warnings). Backend tests ✅ 129/129. **Frontend tests ✅ 20/20 (new).** Frontend build ✅. Backend build ✅.
**Remaining Stage 2 slices (not run):** mobile test infra; lint cleanup (no-explicit-any + exhaustive-deps); image + redundant-override cleanup.
**Verified by:** Command output in this session.

## 2026-11-09 — Stage 1: build and CI stability
**Did:**
1. Root `.npmrc` `node-linker=hoisted` → `isolated`. Aligns local installs with CI build job (which sets `npm_config_node_linker: isolated` in env) and Vercel install command (same override). Removes the duplicate-React useRef null on frontend static export.
2. `pnpm install` re-run with the new linker — 1330 packages resolved, no errors.
3. `.github/workflows/ci.yml`: uncommented the `test` job, renamed to `Backend tests`, changed `needs: build` → `needs: lint-and-typecheck` (tests don't depend on a build artefact), added an explicit `prisma:generate` step before tests, scoped command to `pnpm --filter @rupayaid/api test` (frontend/mobile have no `test` script yet, so `pnpm -r test` would be a no-op there — explicit is safer).
4. Inspected `mobile/.gitignore` diff — single-byte change: trailing newline added. No `.gitignore` rule changed. Retaining it; a terminal newline is good hygiene.
**Files:** `.npmrc`, `.github/workflows/ci.yml`, `docs/PROJECT_STATUS.md`, `docs/DEVELOPMENT_LOG.md`.
**Tests:** Typecheck × 3 ✅. Lint × 3 ✅. Backend tests 129/129 ✅. Backend build ✅. Frontend build ✅ (was failing before this change). CI YAML inspected via diff; GitHub Actions config valid shape.
**Remaining:** Frontend/mobile have no test infra yet (see Stage 2).
**Verified by:** Command output in this session.

## 2026-11-09 — Read-only technical health audit
**Did:** Ran typecheck / lint / test / build across all workspaces. Recorded commands and results in `docs/PROJECT_STATUS.md` under "Health audit — 2026-11-09". No code changed.
**Files:** `docs/PROJECT_STATUS.md`, `docs/DEVELOPMENT_LOG.md`.
**Tests:** Backend typecheck ✅, frontend typecheck ✅, mobile typecheck ✅, backend lint ✅, frontend lint ✅ (7 warnings), mobile lint ✅ (16 warnings), backend tests ✅ 129/129, backend build ✅, frontend build ❌ (duplicate-React useRef null on `/404` + `/500`). Frontend/mobile have no `test` script.
**Remaining:** Do not fix in this pass. Prioritized list delivered in chat (Critical/High/Medium/Low).
**Verified by:** Command output in this session.

## 2026-11-09 — Set up long-term project memory
**Did:** Created `CLAUDE.md`, `docs/PROJECT_STATUS.md`, `docs/TECHNICAL_DECISIONS.md`, `docs/DEVELOPMENT_LOG.md`. Inspected backend modules (`backend/src/modules/*`), Prisma schema (36 models), frontend routes under `frontend/src/app`, mobile routes under `mobile/app`, CI workflow, `README.md`, and `packages/docs/*`.
**Files:** `CLAUDE.md`, `docs/PROJECT_STATUS.md`, `docs/TECHNICAL_DECISIONS.md`, `docs/DEVELOPMENT_LOG.md`.
**Tests:** None run. No application code modified.
**Remaining:**
- Run `pnpm typecheck` and `pnpm test` to produce a real baseline for `PROJECT_STATUS.md`.
- Verify admin RBAC coverage across admin routes.
- Confirm disbursement rail integration (looks absent from code).
- Confirm Razorpay webhook signature verification in production config.
**Verified by:** Code read only. Nothing exercised in a running app.
```

## 2026-12-10 — Referral Commission & Membership Rewards (plan + Phases 1–7)

**Did:**
- Wrote [`REFERRAL_COMMISSION_IMPLEMENTATION_PLAN.md`](../REFERRAL_COMMISSION_IMPLEMENTATION_PLAN.md) covering architecture, schema, risks, 10 unresolved business questions.
- Locked the 10 business decisions (§9 of the plan).
- **Phase 1 — schema + migration + seed.** 11 new models (`CommissionPolicy`, `CommissionReferralSlab`, `CommissionIncomeSlab`, `CommissionPolicyHistory`, `MembershipRewardPolicy`, `MembershipPhaseRow`, `MembershipEnrollment`, `CommissionEntry`, `CommissionPayout`, `CommissionPayoutEntry`, `MembershipReward`), 10 new enums, 2 enum extensions (`PaymentType`, `AuditLogActionType`), 1 ledger-category extension. Seeded `FINANCE_ADMIN` role, 2 ledgers (`GL-010 Commission Payable`, `GL-011 Membership Rewards Payable`), default commission policy v1 (FRD slabs), default membership reward policy v1 (₹100 flat), `membership_phases` row with threshold 100, 4 system settings including the master kill switch `commission.enabled` (default `false`). Migration file at `backend/prisma/migrations/20261210120000_commission_system/`.
- **Phase 2 — commission engine.** Pure functions `selectReferralSlab`, `selectIncomeSlab`, `combineBps`, `computeCommission`, `computeReversal` in `backend/src/modules/commission/commission-engine.ts`. Service layer `CommissionService` with `onInterestCollected` + `onInterestReversed` hooks. 23 unit tests.
- **Phase 3 — payment hook.** Wired `onInterestCollected` into `settleSuccessfulPayment` inside the same transaction. Guarded by `commission.enabled` flag, interest > 0, non-null `userId`. Wrapped in try/catch so a commission bug cannot block a legitimate repayment. 5 hook integration tests.
- **Phase 4 — admin APIs + two frontend pages.** `/api/admin/commissions/*` (dashboard, config CRUD + publish with version bump + history snapshot, ledger, approve/hold/release, build-payout + list + mark-paid, reports) and `/api/admin/membership/*` (phase, enrollments, approve with atomic phase1_sequence, rewards). All mutating endpoints gated by `FINANCE_ADMIN` role. Frontend: Commissions and Memberships nav entries, `/admin/commissions` dashboard, `/admin/commissions/config` with draft-create and publish buttons.
- **Phase 5 — customer APIs + /earnings on web + /(app)/earnings on mobile.** `/api/v1/commissions/me/{summary,ledger,payouts,rewards}`. Referee names redacted to first name + initial. Mobile and web pages with tier progress block.
- **Phase 6 — membership engine.** `MembershipService` with `onMembershipPaid` (creates/attaches enrollment on `MEMBERSHIP_FEE` payment), `onMembershipApproved` (generates `MembershipReward` idempotently), `maybeTransitionPhase` (PHASE_1 → PHASE_2 at threshold). Hooked into `applyProviderOutcome` with a type-based branch. Admin reward approve + mark-paid endpoints. 8 engine tests.
- **Phase 7 — lint + docs.** Fixed 4 `react/no-unescaped-entities` errors. Updated `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`, this log.
- Also fixed 3 pre-existing failing test suites (`loans.service.spec`, `loans.integration.spec`, `eligibility.service.spec`) that were breaking because the earlier referral-tier work added `prisma.referral.count` calls without stubs; added stubs and updated one expectation (`eligibleAmount`) to match the tier cap.

**Files:** see the plan, this log's entry list, and `git status`. New backend modules: `commission/`, `admin-commission/`, `membership/`, `admin-membership/`. New frontend routes: `/admin/commissions`, `/admin/commissions/config`, `/(app)/earnings`. New mobile route: `/(app)/earnings`.

**Tests:** `pnpm exec jest` → **274/274 pass** (was 252/261 at session start). `pnpm typecheck` across all 7 workspaces → clean. `pnpm lint` → clean.

**Remaining:**
- **No migration applied yet.** User must run `pnpm db:migrate` to apply the 3 pending migrations (`min_age_eighteen`, `disable_income_rule`, `commission_system`).
- **No commit, no push.** Per standing instruction this session.
- **Not in Phase 4b (deferred):** admin ledger approval UI, payouts build-batch UI, slab editor UI, membership enrollments admin page, membership rewards admin page, reports CSV export, config history viewer.
- **Customer-facing gap:** no "Join membership" flow / endpoint to create a `MEMBERSHIP_FEE` payment. The engine will handle it when such a payment arrives; the UI path to initiate one is not built.
- **Payouts:** manual mark-paid only (per Q9). RazorpayX Payouts integration deferred.
- **Mobile Referral screen:** no link to `/earnings` yet.

**Verified by:** code read + `pnpm typecheck` + `pnpm exec jest` + `pnpm lint`. Nothing exercised in a running app.
