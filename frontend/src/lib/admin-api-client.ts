import { boundedFetch } from './bounded-fetch';
import { clearAdminAuth, readAdminAuth, writeAdminAuth } from '@/lib/admin-auth-storage';
import type { StoredAdminAuth } from '@/lib/admin-auth-storage';

const CUSTOMER_API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';
const API_ORIGIN = CUSTOMER_API_BASE.replace(/\/api\/v1\/?$/, '');
const SKIP_BEARER = new Set(['/api/admin/auth/login']);

export interface AdminPublicProfile {
  id: string;
  username: string;
  status: string;
}

export interface AdminReferral {
  id: string;
  referredName: string;
  referredPhone: string;
  code: string;
  status: string;
  createdAt: string;
  consentAttestedAt: string;
  consentVersion: string;
  referrer: { id: string; firstName: string; lastName: string; email: string | null };
}
export interface AdminReferralPage {
  data: AdminReferral[];
  total: number;
  page: number;
  totalPages: number;
}

export interface ReferralCreditEligibility {
  referralId: string;
  referrerId: string;
  refereeId: string | null;
  status: string;
  alreadyCredited: boolean;
  eligible: boolean;
  checks: { kycApproved: boolean; hasDisbursement: boolean; hasFirstEmiPaid: boolean };
  reason: string | null;
  referrer: { id: string; firstName: string | null; lastName: string | null; email: string | null } | null;
  referee: { id: string; firstName: string | null; lastName: string | null; email: string | null } | null;
  suggestedReward?: number | null;
  conditions?: ReferralSuccessConditions;
}

export interface StaffNotification {
  id: string;
  type: string;
  title: string | null;
  body: string | null;
  applicationNumber?: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface StaffNotificationPage {
  data: StaffNotification[];
  unreadCount: number;
  total: number;
  totalPages: number;
}

export interface ReferralSuccessConditions {
  kycApproved: boolean;
  fundsDisbursed: boolean;
  firstEmiPaid: boolean;
}

export interface AdminLoanProduct {
  id: string;
  code: string;
  name: string;
  description: string | null;
  minAmount: string;
  maxAmount: string;
  minTenureMonths: number;
  maxTenureMonths: number;
  baseInterestRate: string;
  insuranceRate: string | null;
  penaltyRate: string | null;
  allowedFrequencies: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'> | null;
  tenureOptionsConfig: unknown;
  isRepaymentEnabled: boolean;
  isActive: boolean;
}

export interface ReferralSettings {
  /** Funds limit for customers who joined with a referral code. */
  fundsRule: { baseAmount: number; perReferralAmount: number };
  /** Funds limits kept for accounts that existed before the referral-code rule. */
  milestones: Array<{ referrals: number; reward: number }>;
  fundsTiers: Array<{ minReferrals: number; maxAmount: number; label: string }>;
  rewardPerReferral: number | null;
  successConditions: ReferralSuccessConditions;
}

export interface AdminLoanProductUpdate {
  name: string;
  description: string;
  minAmount: number;
  maxAmount: number;
  minTenureMonths: number;
  maxTenureMonths: number;
  baseInterestRate: number;
  allowedFrequencies: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>;
  tenureOptionsConfig: Record<string, unknown>;
  isRepaymentEnabled: boolean;
  isActive: boolean;
}

export interface AdminLoginResult {
  accessToken: string;
  expiresIn: number;
  admin: AdminPublicProfile;
}

function errorMessage(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return 'Unable to sign in. Try again.';
  }
  const data = payload as { message?: unknown; error?: unknown };
  if (Array.isArray(data.message)) {
    return data.message.map(String).join(', ');
  }
  if (typeof data.message === 'string' && data.message) {
    return data.message;
  }
  if (typeof data.error === 'string' && data.error) {
    return data.error;
  }
  return 'Unable to sign in. Try again.';
}

class AdminApiClient {
  private tokens: StoredAdminAuth | null = null;

  setTokens(tokens: StoredAdminAuth | null) {
    this.tokens = tokens;
  }

  private resolveTokens(): StoredAdminAuth | null {
    return this.tokens || readAdminAuth();
  }

  private async request<T>(
    endpoint: string,
    options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; params?: Record<string, string> } = {},
  ): Promise<{
    success: boolean;
    data?: T;
    error?: string;
    status: number;
  }> {
    const { method = 'GET', body, params } = options;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const tokens = this.resolveTokens();
    if (tokens?.accessToken && !SKIP_BEARER.has(endpoint)) {
      headers.Authorization = `Bearer ${tokens.accessToken}`;
    }

    let url = `${API_ORIGIN}${endpoint}`;
    if (params) {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value) {
          search.set(key, value);
        }
      }
      const qs = search.toString();
      if (qs) {
        url += `?${qs}`;
      }
    }

    try {
      const response = await boundedFetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const payload = await response.json().catch((error) => { if (error instanceof SyntaxError) return {}; throw error; });

      if (response.status === 401 && !SKIP_BEARER.has(endpoint)) {
        clearAdminAuth();
        this.tokens = null;
      }

      if (!response.ok) {
        return { success: false, error: errorMessage(payload), status: response.status };
      }

      return {
        success: true,
        data: (payload as { data?: T }).data ?? (payload as T),
        status: response.status,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Network error',
        status: 0,
      };
    }
  }

  login(username: string, password: string) {
    return this.request<AdminLoginResult>('/api/admin/auth/login', {
      method: 'POST',
      body: { username, password },
    });
  }

  me() {
    return this.request<AdminPublicProfile>('/api/admin/auth/me');
  }

  logout() {
    return this.request<{ success: boolean }>('/api/admin/auth/logout', { method: 'POST' });
  }

  kycStats() {
    return this.request<AdminDashboardStats>('/api/admin/dashboard/stats');
  }

  kycList(params?: { page?: number; limit?: number; status?: string; search?: string }) {
    const query: Record<string, string> = {};
    if (params?.page) query.page = String(params.page);
    if (params?.limit) query.limit = String(params.limit);
    if (params?.status) query.status = params.status;
    if (params?.search) query.search = params.search;
    return this.request<AdminKycListResult>('/api/admin/kyc', { params: query });
  }

  kycById(id: string) {
    return this.request<AdminKycDetail>(`/api/admin/kyc/${id}`);
  }

  kycApprove(id: string) {
    return this.request<{ id: string; status: string; reviewedAt: string | null; reviewedBy: string | null }>(
      `/api/admin/kyc/${id}/approve`,
      { method: 'POST' },
    );
  }

  kycDecline(id: string, reason: string) {
    return this.request<{
      id: string;
      status: string;
      declineReason: string | null;
      reviewedAt: string | null;
      reviewedBy: string | null;
    }>(`/api/admin/kyc/${id}/decline`, { method: 'POST', body: { reason } });
  }

  kycDocumentUrl(kycId: string, documentId: string) {
    return this.request<{ downloadUrl: string; expiresInSeconds: number }>(
      `/api/admin/kyc/${kycId}/documents/${documentId}/url`,
    );
  }

  loanList(params?: { page?: number; limit?: number; status?: string; search?: string }) {
    const query: Record<string, string> = {};
    if (params?.page) query.page = String(params.page);
    if (params?.limit) query.limit = String(params.limit);
    if (params?.status) query.status = params.status;
    if (params?.search) query.search = params.search;
    return this.request<AdminLoanListResult>('/api/admin/loans', { params: query });
  }

  referralList(params: { page: number; status?: string; search?: string }) {
    return this.request<AdminReferralPage>('/api/admin/referrals', {
      params: { page: String(params.page), limit: '20', status: params.status || '', search: params.search || '' },
    });
  }

  updateReferralStatus(id: string, status: string) {
    return this.request<{ id: string; status: string }>(`/api/admin/referrals/${id}/status`, {
      method: 'PATCH', body: { status },
    });
  }

  staffNotifications(page = 1) {
    return this.request<StaffNotificationPage>('/api/admin/notifications', { params: { page: String(page), limit: '20' } });
  }

  staffNotificationRead(id: string) {
    return this.request<{ updated: number }>(`/api/admin/notifications/${id}/read`, { method: 'PATCH' });
  }

  staffNotificationsReadAll() {
    return this.request<{ updated: number }>('/api/admin/notifications/read-all', { method: 'POST' });
  }

  referralSettings() {
    return this.request<ReferralSettings>('/api/admin/referrals/settings');
  }

  referralSettingsUpdate(body: Partial<ReferralSettings>) {
    return this.request<ReferralSettings>('/api/admin/referrals/settings', { method: 'PATCH', body });
  }

  referralCreditPending(limit?: number) {
    return this.request<
      Array<{
        referralId: string;
        code: string;
        status: string;
        createdAt: string;
        referrer: { id: string; firstName: string | null; lastName: string | null; email: string | null } | null;
        referee: { id: string; firstName: string | null; lastName: string | null; email: string | null } | null;
      }>
    >('/api/admin/commissions/credit/pending', {
      params: limit ? { limit: String(limit) } : undefined,
    });
  }

  referralCreditPreview(referralId: string) {
    return this.request<ReferralCreditEligibility>(
      `/api/admin/commissions/credit/preview/${referralId}`,
    );
  }

  referralCreditCommit(body: { referralId: string; rewardAmount: string; note?: string }) {
    return this.request<{ id: string; status: string; rewardAmount: string | null; paidAt: string | null }>(
      '/api/admin/commissions/credit',
      { method: 'POST', body },
    );
  }

  loanById(id: string) {
    return this.request<AdminLoanDetail>(`/api/admin/loans/${id}`);
  }

  loanProductById(id: string) {
    return this.request<{
      id: string;
      name: string;
      minAmount: string;
      maxAmount: string;
      minTenureMonths: number;
      maxTenureMonths: number;
      allowedFrequencies: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>;
      isRepaymentEnabled: boolean;
    }>(`/api/v1/loan-products/${id}`);
  }

  adminLoanProductList() {
    return this.request<AdminLoanProduct[]>('/api/admin/loan-products');
  }

  adminLoanProductCreate(body: {
    code: string;
    name: string;
    description?: string;
    minAmount: number;
    maxAmount: number;
    minTenureMonths: number;
    maxTenureMonths: number;
    baseInterestRate: number;
    allowedFrequencies?: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>;
    isRepaymentEnabled?: boolean;
  }) {
    return this.request<AdminLoanProduct>('/api/admin/loan-products', { method: 'POST', body });
  }

  adminLoanProductUpdate(id: string, body: Partial<AdminLoanProductUpdate>) {
    return this.request<AdminLoanProduct>(`/api/admin/loan-products/${id}`, {
      method: 'PATCH',
      body,
    });
  }

  loanApprove(id: string, body: {
    approvedAmount: number;
    approvedTenure: number;
    approvedInterest: number;
    interestAmount?: number;
    repaymentFrequency?: 'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME';
    requiresCustomerAcceptance?: boolean;
    reason?: string;
  }) {
    return this.request(`/api/admin/loans/${id}/approve`, { method: 'POST', body });
  }

  loanReject(id: string, reason: string) {
    return this.request(`/api/admin/loans/${id}/reject`, { method: 'POST', body: { reason } });
  }

  disbursementList(loanApplicationId?: string) {
    return this.request<AdminDisbursementListItem[]>('/api/admin/disbursements', {
      params: loanApplicationId ? { loanApplicationId } : undefined,
    });
  }

  disbursementInitiate(body: {
    loanApplicationId: string;
    amount: number;
    method?: string;
  }) {
    return this.request('/api/admin/disbursements', { method: 'POST', body });
  }

  beneficiaryReveal(loanId: string) {
    return this.request<{ accountNumber: string }>(`/api/admin/loans/${loanId}/beneficiary/reveal`, { method: 'POST' });
  }

  beneficiaryVerify(loanId: string, body: { method: BankVerificationMethod; reference: string }) {
    return this.request<AdminBeneficiary>(`/api/admin/loans/${loanId}/beneficiary/verify`, { method: 'POST', body });
  }

  disbursementStatus(id: string, status: string, providerReference?: string) {
    return this.request(`/api/admin/disbursements/${id}/status`, {
      method: 'PATCH',
      body: { status, providerReference },
    });
  }

  repaymentsOverdue() {
    return this.request<AdminOverdueItem[]>('/api/admin/repayments/overdue');
  }

  paymentsList() {
    return this.request<AdminPaymentItem[]>('/api/admin/payments');
  }

  // ─── Commission ─────────────────────────────────────────────────────────
  commissionDashboard() {
    return this.request<AdminCommissionDashboard>('/api/admin/commissions/dashboard');
  }

  commissionPolicyList() {
    return this.request<AdminCommissionPolicy[]>('/api/admin/commissions/config');
  }

  commissionPolicyGet(id: string) {
    return this.request<AdminCommissionPolicy>(`/api/admin/commissions/config/${id}`);
  }

  commissionPolicyCreateDraft(body: CommissionPolicyDraftInput) {
    return this.request<AdminCommissionPolicy>('/api/admin/commissions/config/draft', {
      method: 'POST',
      body,
    });
  }

  commissionPolicyPublish(id: string) {
    return this.request<AdminCommissionPolicy>(`/api/admin/commissions/config/${id}/publish`, { method: 'POST' });
  }

  commissionLedger(params: Record<string, string | number | undefined> = {}) {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) cleaned[k] = String(v);
    }
    return this.request<AdminCommissionLedger>('/api/admin/commissions/ledger', { params: cleaned });
  }

  commissionApprove(id: string) {
    return this.request(`/api/admin/commissions/${id}/approve`, { method: 'POST' });
  }

  commissionHold(id: string, reason: string) {
    return this.request(`/api/admin/commissions/${id}/hold`, { method: 'POST', body: { reason } });
  }

  commissionRelease(id: string, notes?: string) {
    return this.request(`/api/admin/commissions/${id}/release`, { method: 'POST', body: { notes } });
  }

  commissionBuildPayout(body: { commissionEntryIds: string[]; notes?: string }) {
    return this.request('/api/admin/commissions/payouts', { method: 'POST', body });
  }

  commissionPayouts() {
    return this.request<AdminCommissionPayout[]>('/api/admin/commissions/payouts');
  }

  commissionMarkPayoutPaid(id: string, body: { externalRef?: string; notes?: string }) {
    return this.request(`/api/admin/commissions/payouts/${id}/mark-paid`, { method: 'POST', body });
  }

  // ─── Membership ─────────────────────────────────────────────────────────
  membershipPhase() {
    return this.request<AdminMembershipPhase>('/api/admin/membership/phase');
  }

  membershipEnrollments(status?: string) {
    return this.request<AdminMembershipEnrollment[]>('/api/admin/membership/enrollments', {
      params: status ? { status } : undefined,
    });
  }

  membershipApprove(id: string) {
    return this.request(`/api/admin/membership/enrollments/${id}/approve`, { method: 'POST' });
  }

  membershipReject(id: string, reason?: string) {
    return this.request(`/api/admin/membership/enrollments/${id}/reject`, { method: 'POST', body: { reason } });
  }

  membershipRewards(status?: string) {
    return this.request<AdminMembershipReward[]>('/api/admin/membership/rewards', {
      params: status ? { status } : undefined,
    });
  }

  membershipRewardApprove(id: string) {
    return this.request(`/api/admin/membership/rewards/${id}/approve`, { method: 'POST' });
  }

  membershipRewardMarkPaid(id: string) {
    return this.request(`/api/admin/membership/rewards/${id}/mark-paid`, { method: 'POST' });
  }
}

export interface AdminCommissionDashboard {
  activePolicy: { id: string; version: number; method: string; combineFormula: string } | null;
  totals: { count: number; totalEarned: string };
  byStatus: Array<{ status: string; count: number; total: string }>;
  last30Days: Array<{ date: string; amount: string; status: string }>;
}
export interface AdminCommissionReferralSlab {
  id: string;
  minCount: number;
  maxCount: number | null;
  percentBps: number;
  isActive: boolean;
}
export interface AdminCommissionIncomeSlab {
  id: string;
  minAmount: string;
  maxAmount: string | null;
  percentBps: number;
  isActive: boolean;
}
export interface AdminCommissionPolicy {
  id: string;
  version: number;
  status: 'DRAFT' | 'ACTIVE' | 'RETIRED';
  method: 'REFERRAL_COUNT' | 'INTEREST_INCOME' | 'COMBINED';
  combineFormula: 'MULTIPLY' | 'MAX' | 'MIN' | 'ADD';
  countWindow: 'LIFETIME' | 'MONTHLY' | 'ROLLING_90D' | 'ROLLING_365D';
  effectiveFrom: string | null;
  effectiveTo: string | null;
  publishedAt: string | null;
  notes: string | null;
  createdAt: string;
  referralSlabs: AdminCommissionReferralSlab[];
  incomeSlabs: AdminCommissionIncomeSlab[];
}
export interface CommissionPolicyDraftInput {
  method?: 'REFERRAL_COUNT' | 'INTEREST_INCOME' | 'COMBINED';
  combineFormula?: 'MULTIPLY' | 'MAX' | 'MIN' | 'ADD';
  countWindow?: 'LIFETIME' | 'MONTHLY' | 'ROLLING_90D' | 'ROLLING_365D';
  effectiveFrom?: string;
  notes?: string;
  referralSlabs?: Array<{ minCount: number; maxCount?: number | null; percentBps: number }>;
  incomeSlabs?: Array<{ minAmount: string; maxAmount?: string | null; percentBps: number }>;
}
export interface AdminCommissionEntry {
  id: string;
  referrerId: string;
  refereeId: string;
  commissionEarned: string;
  payoutStatus: 'ACCRUED' | 'APPROVED' | 'ON_HOLD' | 'PAID' | 'REVERSED' | 'FAILED';
  transactionDate: string;
  percentBpsApplied: number;
  interestInThisEvent: string;
  referrer: { id: string; firstName: string; lastName: string; email: string | null };
  referee: { id: string; firstName: string; lastName: string };
}
export interface AdminCommissionLedger {
  total: number;
  limit: number;
  offset: number;
  rows: AdminCommissionEntry[];
}
export interface AdminCommissionPayout {
  id: string;
  referrerId: string;
  amount: string;
  status: 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'CANCELLED';
  initiatedAt: string;
  paidAt: string | null;
  externalRef: string | null;
  referrer: { id: string; firstName: string; lastName: string; email: string | null };
  entries: Array<{ commissionEntryId: string; amountIncluded: string }>;
}
export interface AdminMembershipPhase {
  current: {
    id: string;
    phase: 'PHASE_1' | 'PHASE_2';
    thresholdCustomers: number | null;
    activatedAt: string;
  } | null;
  phase1ApprovedCount: number;
}
export interface AdminMembershipEnrollment {
  id: string;
  userId: string;
  phase: 'PHASE_1' | 'PHASE_2';
  phase1Sequence: number | null;
  enrollmentFee: string;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  approvedAt: string | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string | null };
  payment: { id: string; amount: string; status: string } | null;
}
export interface AdminMembershipReward {
  id: string;
  rewardAmount: string;
  status: 'PENDING' | 'APPROVED' | 'ON_HOLD' | 'PAID' | 'REVERSED' | 'REJECTED';
  createdAt: string;
  referrer: { id: string; firstName: string; lastName: string; email: string | null };
  referee: { id: string; firstName: string; lastName: string };
}

export interface AdminKycStats {
  total: number;
  pendingReview: number;
  approved: number;
  declined: number;
}

export interface AdminDashboardStats extends AdminKycStats {
  loans: {
    total: number;
    pendingReview: number;
    approved: number;
    rejected: number;
  };
  disbursements: {
    pending: number;
    success: number;
  };
  overdueCount: number;
}

export interface AdminLoanListItem {
  id: string;
  applicationNumber: string;
  status: string;
  amountRequested: string;
  tenureMonths: number;
  submittedAt: string | null;
  createdAt: string;
  productName: string;
  customerName: string;
  mobile: string | null;
}

export interface AdminLoanListResult {
  data: AdminLoanListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type BankVerificationMethod = 'PENNY_DROP' | 'CANCELLED_CHEQUE' | 'PASSBOOK' | 'BANK_STATEMENT';

export interface AdminBeneficiary {
  accountHolderName: string | null;
  bankName: string | null;
  ifsc: string | null;
  accountType: string | null;
  accountLastFour: string | null;
  verification: { verifiedAt: string; method: string | null; reference: string | null } | null;
}

export interface AdminLoanDetail {
  id: string;
  applicationNumber: string;
  status: string;
  currentState: string;
  amountRequested: string;
  tenureMonths: number;
  repaymentFrequency?: 'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME' | null;
  estimatedInterest?: string | null;
  interestRate: string;
  submittedAt: string | null;
  createdAt: string;
  product: { id: string; name: string } | null;
  customer: { id: string; name: string; email: string | null; mobile: string | null };
  fundsLimit: {
    basis: 'REFERRAL_CODE' | 'EXISTING_ACCOUNT' | 'NO_REFERRAL_CODE';
    referralCount: number;
    maxAmount: number;
    label: string;
  };
  payout: { beneficiary: AdminBeneficiary | null; blockedReason: string | null; canRevealAccount: boolean };
  approval: {
    decision: string;
    approvedAmount: string | null;
    approvedTenure: number | null;
    approvedInterest: string | null;
    reason: string | null;
    approvedAt: string;
    approvedByName: string | null;
  } | null;
  disbursements: Array<{
    id: string;
    amount: string;
    method: string;
    status: string;
    providerReference: string | null;
    successAt: string | null;
    createdAt: string;
    beneficiaryName: string | null;
    beneficiaryBankName: string | null;
    /** Last 4 digits only. */
    beneficiaryAccount: string | null;
    beneficiaryIfsc: string | null;
  }>;
  schedule: Array<{
    id: string;
    sequence: number;
    dueDate: string;
    totalAmount: string;
    paidAmount: string;
    status: string;
  }>;
  timeline: Array<{ fromState: string; toState: string; reason: string | null; createdAt: string }>;
}

export interface AdminDisbursementListItem {
  id: string;
  loanApplicationId: string;
  applicationNumber: string | null;
  amount: string;
  method: string;
  status: string;
  providerReference: string | null;
  createdAt: string;
  successAt: string | null;
}

export interface AdminOverdueItem {
  id: string;
  loanApplicationId: string;
  applicationNumber: string;
  sequence: number;
  dueDate: string;
  totalAmount: string;
  paidAmount: string;
  status: string;
  customerName: string;
  mobile: string | null;
}

export interface AdminPaymentItem {
  id: string;
  applicationNumber: string | null;
  customerName: string;
  amount: string;
  status: string;
  method: string;
  direction: string;
  createdAt: string;
  capturedAt: string | null;
}

export interface AdminKycListItem {
  id: string;
  customerId: string;
  customerName: string;
  mobile: string | null;
  submittedAt: string | null;
  status: string;
}

export interface AdminKycListResult {
  data: AdminKycListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminKycDocument {
  id: string;
  documentType: string;
  fileName: string;
  status: string;
  mimeType: string | null;
  fileSizeBytes: number | null;
  uploadedAt: string;
}

export interface AdminKycDetails {
  dateOfBirth: string | null;
  gender: string | null;
  fatherOrSpouseName: string | null;
  maritalStatus: string | null;
  nationality: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  residenceType: string | null;
  panLastFour: string | null;
  aadhaarLastFour: string | null;
  /** Full numbers; null when only the last 4 were ever collected. */
  panNumber: string | null;
  aadhaarNumber: string | null;
  accountNumber: string | null;
  bankVerifiedAt: string | null;
  idDocumentType: string | null;
  accountHolderName: string | null;
  accountLastFour: string | null;
  ifsc: string | null;
  bankName: string | null;
  accountType: string | null;
}

export interface AdminKycDetail {
  id: string;
  status: string;
  referenceCode: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewer: string | null;
  declineReason: string | null;
  customer: {
    id: string;
    name: string;
    firstName: string | null;
    lastName: string | null;
    mobile: string | null;
    phoneVerified: boolean;
    email: string | null;
    address: string | null;
  };
  details: AdminKycDetails | null;
  documents: AdminKycDocument[];
}

export const adminApiClient = new AdminApiClient();

export async function requireAdminApi<T>(
  promise: Promise<{ success: boolean; data?: T; error?: string }>,
): Promise<T> {
  const response = await promise;
  if (!response.success || response.data === undefined) {
    throw new Error(response.error || 'Request failed');
  }
  return response.data;
}

export function persistAdminSession(result: AdminLoginResult) {
  const tokens = { accessToken: result.accessToken };
  writeAdminAuth(tokens);
  adminApiClient.setTokens(tokens);
}
