# RupayAid — Full App Test Plan (Case Study)

Use this to test every feature on the **web app**, the **admin portal** and the **mobile app**.
Tick each box when it passes. If something fails, write the case ID (e.g. `FUN-07`), what you did, what you expected and what happened.

---

## 0. Before you start

### 0.1 Setup
- [ ] Backend running (`pnpm dev:api`, port 3001) — restart it so the latest code and database changes load.
- [ ] Web app running (`pnpm dev:web`, port 3000) or the deployed Vercel URL.
- [ ] Mobile app running (`pnpm dev:mobile`) on a real phone via Expo Go, pointed at the same backend.
- [ ] For the new **app icon and splash screen**, a fresh EAS build is needed (Expo Go shows the Expo icon).

### 0.2 Test accounts
Only present if `pnpm db:seed` was run on this database.

| Role | Email | Password |
|---|---|---|
| Admin | admin@rupayaid.com | admin@12345 |
| Underwriter | underwriter@rupayaid.com | uw@12345 |
| Demo customers | aisha@ / rohan@ / priya@ / arjun@ / neha@example.com | customer@123 |

Also create **3 fresh customers** yourself during testing:
- **Customer A** — the referrer (will invite others).
- **Customer B** and **Customer C** — sign up using Customer A's referral link/code.

### 0.3 Things to check on every screen
- Logo shows correctly (not stretched, not blank).
- The word **"Funds"** is used, never "Loan" (customer screens and admin panel).
- Amounts show in ₹ with Indian formatting.
- Loading state shows, then real data (no endless spinner).
- No "Something went wrong" on a normal path.
- Works on a small phone screen (web: resize the browser to mobile width).

---

## 1. Branding (LOGO)

| ID | Steps | Expected |
|---|---|---|
| LOGO-01 | Open the web landing page `/` | Colour Rupay-Aid logo top-left; white logo in the dark footer; logo in the phone mockup. |
| LOGO-02 | Look at the browser tab | Rupay-Aid icon is the tab favicon. |
| LOGO-03 | Open `/login`, `/forgot-password`, `/reset-password` | Logo above the form. |
| LOGO-04 | Log in as a customer on web | Full logo in the sidebar; collapse the sidebar → only the icon shows. |
| LOGO-05 | Log in to `/admin` | Logo on admin login and in the admin sidebar (icon when collapsed). |
| LOGO-06 | Mobile: open login, register, forgot password, reset password | Logo image at top instead of plain text. |
| LOGO-07 | Mobile: home screen header | Logo shows in the header. |
| LOGO-08 | Mobile (EAS build only): phone home screen + app launch | Rupay-Aid app icon; white splash with the stacked logo. |

---

## 2. Sign up, login and password (AUTH)

| ID | Steps | Expected |
|---|---|---|
| AUTH-01 | Web: Create account with name, email, phone, password | Account created, lands on dashboard. |
| AUTH-02 | Sign up with an email that already exists | Clear error, no duplicate account. |
| AUTH-03 | Sign up with a weak/short password | Validation message, not submitted. |
| AUTH-04 | Log in with correct details | Dashboard opens. |
| AUTH-05 | Log in with wrong password | "Invalid" error, stays on login. |
| AUTH-06 | Show/hide password eye icon | Toggles visibility. |
| AUTH-07 | Continue with Google (if configured) | Signs in / creates account. |
| AUTH-08 | Forgot password → enter email | Success message (same message even for unknown email). Reset email arrives. |
| AUTH-09 | Open the reset link → set a new password | Password changed; old one no longer works; new one works. |
| AUTH-10 | Use the same reset link a second time | Rejected as expired/used. |
| AUTH-11 | Stay logged in, close and reopen browser/app | Still logged in (session refresh works). |
| AUTH-12 | Log out (web + mobile) | Returns to login; back button does not show private pages. |
| AUTH-13 | Open `/dashboard` while logged out | Redirected to login. |
| AUTH-14 | Mobile: register, login, logout, forgot password | Same results as web. |
| AUTH-15 | Sign up via referral link `…/login?ref=CODE` | Referral code is pre-filled / attached to the new account. |

---

## 3. Mobile navigation (NAV)

| ID | Steps | Expected |
|---|---|---|
| NAV-01 | Look at the bottom bar | Exactly 5 tabs: **Home, Referrals, My Funds, Wallet, Profile**. |
| NAV-02 | Tap each tab | Correct screen opens; selected tab is highlighted. |
| NAV-03 | Search for an "Alerts" tab/screen | It no longer exists as a tab. |
| NAV-04 | Notifications bell/link (from Home or Profile) | Opens the notifications list. |
| NAV-05 | Android back button from inner screens | Goes back one step, does not exit unexpectedly. |

---

## 4. Home / Dashboard (HOME)

| ID | Steps | Expected |
|---|---|---|
| HOME-01 | New customer opens Home | Greeting with name, KYC status card prompting to complete KYC. |
| HOME-02 | Referral card | Shows own referral code, share/copy button, number of successful referrals. |
| HOME-03 | Milestones | Shows admin-configured referral milestones and progress toward the next one. |
| HOME-04 | Funds summary | No active funds → "Request for Funds" button. Active funds → amount, next EMI date and amount. |
| HOME-05 | Every button on Home | Opens the right screen (no dead buttons). |
| HOME-06 | Request for Funds button on Home | Opens the request screen (no "Browse Products" button). |
| HOME-07 | Pull to refresh (mobile) | Data reloads. |

---

## 5. KYC (KYC)

| ID | Steps | Expected |
|---|---|---|
| KYC-01 | Open KYC, fill personal details | Required fields validated (name, DOB, PAN format, etc.). |
| KYC-02 | Address: State dropdown | Lists all Indian states and UTs. |
| KYC-03 | Pick a State → City dropdown | Shows only cities of that state; changing state clears the city. |
| KYC-04 | Try to submit without a city | Blocked with a message. |
| KYC-05 | Upload documents (photo/PDF) | Upload progress, preview/filename shown. |
| KYC-06 | Upload a wrong file type or very large file | Clear error. |
| KYC-07 | Bank step: account holder name, account number, IFSC, bank name, account type (Savings/Current) | All five are **required** — no "optional"/skip toggle. Missing or wrong IFSC → error; cannot submit KYC without them (also blocked by the server). |
| KYC-07a | Address step | There is **no "Address line 2"** field; one Address field + state, city, pincode. |
| KYC-08 | Review screen | Shows everything entered; Edit goes back. |
| KYC-09 | Submit KYC | Status becomes "Under review"; form is locked. |
| KYC-10 | Customer gets a notification | "KYC submitted" in notifications. |
| KYC-11 | **Admin** approves (see ADM-KYC) → customer refreshes | Status "Approved"; notification "KYC approved"; can now request funds. |
| KYC-12 | **Admin** rejects with reason | Customer sees "Rejected" + reason; can fix and resubmit. |
| KYC-13 | Request funds before KYC is approved (not started, or submitted/under review) | No "Not eligible" message. Shows: "Please complete your KYC first. Once submitted, our team will review your details. You can apply for funds after successful verification." with a Complete KYC / View KYC status button. |

---

## 6. Request for Funds — customer (FUN)

Product limits used below: check the min/max amount and tenure shown on the form.

| ID | Steps | Expected |
|---|---|---|
| FUN-01 | My Funds → "Request for Funds" | Form opens; wording says Funds, not Loan. |
| FUN-02 | Amount below the minimum | Error "Amount must be at least ₹…". |
| FUN-03 | Funds limit by successful referrals (a referral counts once the friend's KYC is approved) | 0 → cannot request ("Refer 1 friend to unlock funds up to ₹10,000"); 1 → max ₹10,000; 2 → ₹15,000; 3+ → ₹20,000 (defaults, admin can change). Entering more than the limit → error. My Funds shows "Your funds limit" and what the next referral unlocks. |
| FUN-04 | Repayment frequency dropdown | Exactly 3 options: **Monthly EMI, Weekly EMI, Days**. |
| FUN-05 | Monthly → duration | Label "Repayment duration (months)"; must be within the product range (e.g. 3–6). |
| FUN-06 | Weekly → duration | Label "(weeks)"; product range applies. |
| FUN-07 | Days → duration | Label "Number of days"; accepts 1–365 (e.g. 15). 0 or 400 → error. |
| FUN-08 | Switch frequency after entering a duration | Duration clears, new limits apply. |
| FUN-09 | Employment type not chosen | Validation error. |
| FUN-10 | Note under the form | Says interest, total and EMI are set by RupayAid on approval. |
| FUN-11 | Submit a valid request | Success toast with application number; status "Submitted". |
| FUN-12 | Admin gets notified | Admin bell shows a new funds request (see ADM-NOTIF). |
| FUN-13 | Try to request again while one is active | Blocked with a reason message on My Funds. |
| FUN-14 | My Funds list | One "Your funds" list with status (Pending review / Approved / Active…). No "Your applications" section, no "View All", no product browse page. Empty list title reads **"Funds"**. |
| FUN-14a | Open a request that is still pending review | Only request details (amount requested, repayment, submitted date) + "Pending review". **No interest or total** before approval. |
| FUN-14b | Open the same request after admin approval | Approved amount, interest, total repayment and EMI split are shown. |
| FUN-15 | Open a request detail | Timeline of status changes. |
| FUN-16 | Mobile: repeat FUN-01 → FUN-11 | Same behaviour as web. |

---

## 7. Admin — Funds review and approval (ADM-FUN)

| ID | Steps | Expected |
|---|---|---|
| ADM-FUN-01 | Admin sidebar | Item is called **Funds** (not Loans). No separate "Funds settings" page. |
| ADM-FUN-02 | Funds list | Title "Funds"; filters/search work; submitted request from FUN-11 appears. |
| ADM-FUN-03 | Open the request | Requested amount, frequency, customer details, status. |
| ADM-FUN-04 | Decision: Repayment frequency | Options **Monthly, Weekly, Days**; not limited by product. |
| ADM-FUN-05 | Monthly/Weekly → number of EMIs | Any whole number 1–365 is accepted (no "product only allows 3–6"). |
| ADM-FUN-06 | Days → "Number of days" | Accepts 1–365. |
| ADM-FUN-07 | Enter 0, 2.5, 400 or letters | Red error, Approve stays disabled. |
| ADM-FUN-08 | **Interest (%)** — single field | Only one interest field; no "Flat interest amount (₹)" or "rate for record". |
| ADM-FUN-09 | Enter amount 10,000, Monthly, 4 EMIs, 12% | Preview: Principal ₹10,000 + Interest 12% (₹1,200) = **₹11,200**, 4 monthly EMIs of ~₹2,800. |
| ADM-FUN-10 | Days, 15 days, 10,000, 5% | Preview: total ₹10,500 paid in one go after 15 days. |
| ADM-FUN-11 | Interest blank, negative, or > 100 | Error, Approve disabled. |
| ADM-FUN-12 | 0% interest | Allowed; total = principal. |
| ADM-FUN-13 | No "Send to customer for acceptance" checkbox | It is gone. |
| ADM-FUN-14 | Click Approve | Toast "Funds approved"; status Approved. |
| ADM-FUN-15 | Customer opens the request (web + mobile) | Sees approved amount, interest, **total**, number of EMIs/days and EMI amount — exactly matching the admin preview. |
| ADM-FUN-16 | Reject with a reason (< 3 chars, then valid) | Short reason blocked; valid → Rejected, customer sees the reason + notification. |
| ADM-FUN-17 | Try approving an already approved request | Decision section no longer shown. |

---

## 8. Disbursement (DIS)

| ID | Steps | Expected |
|---|---|---|
| DIS-01 | Admin opens an approved request → "Start disbursement" | Amount pre-filled; bank fields editable. |
| DIS-02 | Initiate NEFT payout | Disbursement appears in the list and on the Disbursements page. |
| DIS-03 | Mark disbursement success (Disbursements page) | Funds become Active; repayment schedule is generated. |
| DIS-04 | Customer view | Status "Active"/"Disbursed", notification received, schedule visible. |
| DIS-05 | Schedule check (Monthly 4 EMIs) | 4 rows, due a month apart, total of rows = approved total. |
| DIS-06 | Schedule check (Weekly) | Rows a week apart. |
| DIS-07 | Schedule check (Days 15) | 1 row due 15 days after disbursement for the full total. |
| DIS-08 | Failed disbursement | Status Failed; can retry; customer not shown as disbursed. |

---

## 9. Repayments and payments (PAY)

| ID | Steps | Expected |
|---|---|---|
| PAY-01 | Customer → Repayments | Upcoming EMI with due date and amount; past EMIs listed. |
| PAY-02 | Pay next EMI (Razorpay test mode) | Razorpay opens; on success, EMI marked Paid; receipt/payment entry created. |
| PAY-03 | Cancel the Razorpay window | Nothing marked paid; friendly message. |
| PAY-04 | Payment failure (test failure card) | Error shown; EMI still unpaid. |
| PAY-05 | Payments history page | Every payment with date, amount, status. |
| PAY-06 | Admin → Repayments | Same payment visible; overdue items highlighted. |
| PAY-07 | Overdue EMI (due date passed, unpaid) | Status Overdue/Past due; customer gets a reminder notification. |
| PAY-08 | Pay all EMIs | Funds status becomes Closed/Completed; can request new funds again. |
| PAY-09 | Days plan: pay the single amount | Closes in one payment. |

---

## 10. Referrals (REF)

| ID | Steps | Expected |
|---|---|---|
| REF-01 | Customer A → Referrals | Own code + share link (`https://rupayaidwebappp.vercel.app/login?ref=…`). |
| REF-02 | Copy / Share buttons | Copies code/link; share sheet opens on mobile with the message + link. |
| REF-03 | Look for a "Refer someone you know" form (name + mobile) | It no longer exists (web + mobile). |
| REF-04 | Look for "Referral history" | It no longer exists. |
| REF-05 | Customer B signs up with A's link | A's "Sign-ups using your link" shows **Friend 1** with joined date and status — never B's name or mobile number. |
| REF-06 | B meets the success conditions set by admin (e.g. KYC approved) | B becomes **Successful** in A's list; A gets a notification. |
| REF-07 | Reward | A's wallet shows the reward amount configured by admin per successful referral. |
| REF-08 | Milestones | A's progress toward the next milestone updates (e.g. 1/3). |
| REF-09 | After B's KYC is approved | A's funds limit on My Funds rises (0 → ₹10,000). |
| REF-10 | Self-referral (use own code) | Not allowed / not counted. |

---

## 11. Wallet (WAL) — mobile

| ID | Steps | Expected |
|---|---|---|
| WAL-01 | Open Wallet tab | Balance, total earned, paid out. |
| WAL-02 | Transactions list | Referral rewards, commissions, payouts with dates. |
| WAL-03 | Bank account section | Shows KYC bank details (masked). |
| WAL-04 | After REF-07 | New reward visible here. |
| WAL-05 | Empty state for a new customer | Friendly empty message, no error. |

---

## 12. Earnings / Commissions — customer (EARN)

| ID | Steps | Expected |
|---|---|---|
| EARN-01 | Open Earnings (web + mobile) | Totals (earned, pending, paid) and commission rows. |
| EARN-02 | After a referred friend pays interest | Commission row: % applied of interest = amount earned. |

---

## 13. Notifications (NOTIF)

| ID | Steps | Expected |
|---|---|---|
| NOTIF-01 | Open notifications (web + mobile) | List newest first, unread highlighted. |
| NOTIF-02 | Category filters | Filter correctly (KYC, Funds, Payments, Referrals…). |
| NOTIF-03 | Tap an unread notification | Marks read and opens the related screen (KYC, funds detail, wallet…). |
| NOTIF-04 | Mark all as read | Unread count goes to 0. |
| NOTIF-05 | New event while the app is open | Appears within ~30 seconds without reload. |
| NOTIF-06 | Profile → Notification preferences: turn off Email for a category | That category no longer emails; in-app still shows. |
| NOTIF-07 | Turn off SMS for a category | No SMS for that category. |
| NOTIF-08 | OTP / password reset with preferences off | Still delivered (security messages ignore preferences). |

---

## 14. Profile (PROF)

| ID | Steps | Expected |
|---|---|---|
| PROF-01 | View profile | Name, email, phone, address, KYC status. |
| PROF-02 | Edit details → save | Saved; shown after reload. |
| PROF-03 | Address State/City dropdowns | Same rules as KYC-02/03. |
| PROF-04 | Notification preferences | See NOTIF-06/07. |
| PROF-05 | Legal / Help links | Terms, Privacy, Fees, Disclaimer, Grievance open. |
| PROF-06 | Sign out (with confirmation on mobile) | Logged out. |

---

## 15. Admin — dashboard and notifications (ADM)

| ID | Steps | Expected |
|---|---|---|
| ADM-01 | Admin login `/admin` (admin, then underwriter) | Each logs in; wrong password rejected. |
| ADM-02 | Dashboard | Counts (pending KYC, funds requests, disbursements, repayments) match the lists. |
| ADM-03 | Dashboard cards/links | Each opens the right page; labels say Funds. |
| ADM-NOTIF-01 | Bell icon in admin header | Shows unread count of staff alerts (new KYC, new funds request, payment). |
| ADM-NOTIF-02 | Click an alert | Opens the related KYC/funds item; marks read. |
| ADM-NOTIF-03 | Customer notifications | Staff alerts do **not** appear in the customer's notifications. |
| ADM-04 | Admin logout | Returns to admin login. |

---

## 16. Admin — KYC review (ADM-KYC)

| ID | Steps | Expected |
|---|---|---|
| ADM-KYC-01 | KYC list | Submitted KYC from KYC-09 appears, filters work. |
| ADM-KYC-02 | Open a KYC | Details, address, bank, documents viewable/downloadable. |
| ADM-KYC-03 | Approve | Status Approved; customer notified (KYC-11). |
| ADM-KYC-04 | Reject with reason | Customer sees reason (KYC-12). |

---

## 17. Admin — Referral settings (ADM-REF)

| ID | Steps | Expected |
|---|---|---|
| ADM-REF-01 | Referral settings → Reward per successful referral | Change amount, save; reload shows the new value. |
| ADM-REF-02 | Invalid reward (negative/blank) | Blocked. |
| ADM-REF-03 | Referral milestones: add, edit, remove a milestone | Saved; customer Home/Referrals shows the new milestones. |
| ADM-REF-04 | "When a referral is successful": tick KYC approved / Funds disbursed / First EMI paid | Saved; REF-06 follows the chosen conditions. |
| ADM-REF-05 | Change the reward after some rewards were paid | Old rewards keep their old amount; only new ones use the new amount. |
| ADM-REF-06 | Referrals page | All referrals with referrer, friend, status. |
| ADM-REF-07 | Referral settings → "Funds limit by successful referrals": change 1 → ₹12,000, save | Within 30 s the customer's My Funds shows the new limit without logging out. Row for 0 referrals is required. |
| ADM-REF-08 | Change milestones or reward amount | Customer Home/Referrals show the new values within 30 s (no app restart). |
| ADM-05 | Open any admin page (e.g. a funds request), press browser refresh | Stays on the same page. If the session expired, after signing in again you return to that page, not the dashboard. |

---

## 18. Admin — Commissions and memberships (ADM-COM)

| ID | Steps | Expected |
|---|---|---|
| ADM-COM-01 | Commissions overview | Totals load. |
| ADM-COM-02 | Commission policy (config) | Edit %, save, reload shows value; history kept. |
| ADM-COM-03 | Commission ledger | Entries with customer, %, amount; filters work. |
| ADM-COM-04 | Commission payouts | Create/mark payout; customer Wallet/Earnings shows it as paid. |
| ADM-COM-05 | Memberships | List of members and status. |
| ADM-COM-06 | Membership rewards | Rewards list; reward reflected in customer wallet. |

---

## 19. Landing page and legal (WEB)

| ID | Steps | Expected |
|---|---|---|
| WEB-01 | Landing page sections, menu, mobile menu | All links scroll/open correctly. |
| WEB-02 | Contact / WhatsApp / Instagram links | Open correctly. |
| WEB-03 | Sign in button | Goes to `/login`. |
| WEB-04 | Legal pages: terms, privacy, fees, disclaimer, grievance | Each loads with content. |

---

## 20. Full end-to-end story (E2E)

Run this once from start to finish — it touches almost every feature.

1. [ ] Customer A signs up on **web**, completes KYC.
2. [ ] Admin approves A's KYC → A gets notified.
3. [ ] A copies the referral link and Customer B signs up on **mobile** using it.
4. [ ] B completes KYC; admin approves → B is a **successful** referral for A (if KYC is the condition); A's wallet gets the reward; milestone progress moves.
5. [ ] B requests ₹10,000, **Monthly, 4 months**.
6. [ ] Admin bell shows the request; admin sets **12%** interest, 4 monthly EMIs → preview ₹11,200 / ~₹2,800 → Approve.
7. [ ] B sees total ₹11,200 and 4 EMIs of ~₹2,800.
8. [ ] Admin disburses → B's status Active, schedule of 4 monthly EMIs.
9. [ ] B pays EMI 1 via Razorpay → marked Paid; admin sees it in Repayments; A's commission (if enabled) appears.
10. [ ] B pays remaining EMIs → funds Closed; B can request again.
11. [ ] Customer C requests ₹5,000 on **Days, 15 days**; admin approves at 5% → total ₹5,250 due in 15 days; disburse; pay once → Closed.
12. [ ] Customer requests with **Weekly** frequency; admin approves → weekly schedule.
13. [ ] Reject flow: a request is rejected with a reason → customer sees it.

---

## 21. Bug report template

```
Case ID:
Platform: Web / Admin / Mobile (Android/iOS, phone model)
Account used:
Steps:
Expected:
Actual:
Screenshot / screen recording:
```
