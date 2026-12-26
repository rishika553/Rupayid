import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, requireApi } from '@/lib/api-client';
import type {
  CustomerLoan,
  CustomerDashboard,
  CustomerProfile,
  EligibilityResult,
  KycApplication,
  KycStatus,
  LoanApplication,
  LoanProduct,
  NotificationRecord,
  PaginatedNotifications,
  PaymentRecord,
  ReferralMe,
  CustomerRepaymentSchedule,
  FundsLimit,
  LoanRepaymentPreview,
  RepaymentFrequency,
} from '@/lib/types';
import { putFileWithProgress } from '@/lib/kyc';

export function useCustomerDashboard() {
  return useQuery({
    queryKey: ['dashboard', 'customer'],
    queryFn: () => requireApi(apiClient.get<CustomerDashboard>('/dashboard')),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}

export function useLoanProducts() {
  return useQuery({
    queryKey: ['loan-products'],
    queryFn: () => requireApi(apiClient.get<LoanProduct[]>('/loan-products')),
  });
}

export function useLoanProduct(id: string) {
  return useQuery({
    queryKey: ['loan-products', id],
    enabled: Boolean(id),
    queryFn: () => requireApi(apiClient.get<LoanProduct>(`/loan-products/${id}`)),
  });
}

export function useMyLoans() {
  return useQuery({
    queryKey: ['loans', 'my'],
    queryFn: () => requireApi(apiClient.get<LoanApplication[]>('/loans/applications')),
  });
}

export function useLoan(id: string) {
  return useQuery({
    queryKey: ['loans', 'track', id],
    enabled: Boolean(id),
    queryFn: () => requireApi(apiClient.get<CustomerLoan>(`/loans/${id}`)),
    // Staff change the status; keep the tracker current while it is open.
    refetchInterval: 30_000,
  });
}

export function useMyTrackedLoans() {
  return useQuery({
    queryKey: ['loans', 'track', 'me'],
    queryFn: () => requireApi(apiClient.get<CustomerLoan[]>('/loans/me')),
  });
}

export function useEvaluateEligibility() {
  return useMutation({
    mutationFn: (
      input: string | { loanProductId: string; monthlyIncome?: number; employmentType?: string },
    ) =>
      requireApi(
        apiClient.post<EligibilityResult>(
          '/eligibility/evaluate',
          typeof input === 'string' ? { loanProductId: input } : input,
        ),
      ),
  });
}

export function useSaveLoanDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      loanProductId: string;
      amountRequested: number;
      tenureMonths: number;
      repaymentFrequency?: RepaymentFrequency;
      purpose?: string;
      employmentType?: string;
    }) => requireApi(apiClient.post<LoanApplication>('/loans/applications', body)),
    onSuccess: (draft) => {
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.setQueryData(['loans', draft.id], draft);
    },
  });
}

export function useUpdateLoanDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: string;
      amountRequested: number;
      tenureMonths: number;
      repaymentFrequency?: RepaymentFrequency;
      loanProductId?: string;
      purpose?: string;
      employmentType?: string;
    }) =>
      requireApi(apiClient.patch<LoanApplication>(`/loans/applications/${input.id}`, {
        amountRequested: input.amountRequested,
        tenureMonths: input.tenureMonths,
        repaymentFrequency: input.repaymentFrequency,
        loanProductId: input.loanProductId,
        purpose: input.purpose,
        employmentType: input.employmentType,
      })),
    onSuccess: (draft) => {
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.setQueryData(['loans', draft.id], draft);
    },
  });
}

export function useDeleteLoanApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      requireApi(apiClient.delete<{ deleted: boolean }>(`/loans/applications/${id}`)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useSubmitLoanApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => requireApi(apiClient.post<LoanApplication>(`/loans/applications/${id}/submit`)),
    onSuccess: (loan) => {
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.setQueryData(['loans', loan.id], loan);
    },
  });
}

export function useMyKyc() {
  return useQuery({
    queryKey: ['kyc', 'my'],
    queryFn: async () => {
      try {
        const me = await requireApi(apiClient.get<KycApplication>('/kyc/me'));
        return [me];
      } catch (error) {
        if (error instanceof Error && /not found/i.test(error.message)) {
          return [];
        }
        throw error;
      }
    },
  });
}

export function useKycStatus() {
  return useQuery({
    queryKey: ['kyc', 'status'],
    queryFn: () => requireApi(apiClient.get<KycStatus>('/kyc/status')),
  });
}

function invalidateKycEverywhere(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ['kyc'] });
  void queryClient.invalidateQueries({ queryKey: ['customers'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}

export function useCreateKyc() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => requireApi(apiClient.post<KycApplication>('/kyc')),
    onSuccess: () => invalidateKycEverywhere(queryClient),
  });
}

export function useUpdateKyc() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, string | undefined>) =>
      requireApi(apiClient.patch<KycApplication>('/kyc/me', body)),
    onSuccess: () => invalidateKycEverywhere(queryClient),
  });
}

export function useSubmitKyc() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => requireApi(apiClient.post<KycStatus>('/kyc/submit')),
    onSuccess: () => invalidateKycEverywhere(queryClient),
  });
}

export function useAddKycDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      documentType: string;
      file: File;
      onProgress?: (percent: number) => void;
    }) => {
      input.onProgress?.(8);
      const upload = await requireApi(
        apiClient.post<{
          objectKey: string;
          uploadUrl: string;
          contentType: string;
        }>('/kyc/documents/upload-url', {
          documentType: input.documentType,
          mimeType: input.file.type,
          fileSizeBytes: input.file.size,
        }),
      );
      input.onProgress?.(18);
      await putFileWithProgress(upload.uploadUrl, input.file, upload.contentType, (percent) => {
        input.onProgress?.(18 + Math.round(percent * 0.72));
      });
      input.onProgress?.(94);
      const document = await requireApi(
        apiClient.post('/kyc/documents', {
          documentType: input.documentType,
          objectKey: upload.objectKey,
          mimeType: input.file.type,
          fileSizeBytes: input.file.size,
        }),
      );
      input.onProgress?.(100);
      return document;
    },
    onSuccess: () => invalidateKycEverywhere(queryClient),
  });
}

export function useKycDocumentPreview() {
  return useMutation({
    mutationFn: (documentId: string) =>
      requireApi(apiClient.get<{ downloadUrl: string; expiresInSeconds: number }>(`/kyc/documents/${documentId}/url`)),
  });
}

export function useFundsLimit() {
  return useQuery({
    queryKey: ['eligibility', 'funds-limit'],
    queryFn: () => requireApi(apiClient.get<FundsLimit>('/eligibility/funds-limit')),
    // Limits and KYC status change from the admin side; always show the current values.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });
}

export type ReferralRewardSettings = {
  convertedCount: number;
  earnedRewards: string;
  milestones: Array<{ referrals: number; reward: number; achieved: boolean }>;
  rewardPerReferral?: number | null;
  successConditions?: { kycApproved: boolean; fundsDisbursed: boolean; firstEmiPaid: boolean };
};

export function useReferralMilestones() {
  return useQuery({
    queryKey: ['referrals', 'milestones'],
    queryFn: () => requireApi(apiClient.get<ReferralRewardSettings>('/referrals/milestones')),
    // Admins edit milestones and rewards; always show the latest values.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });
}

export function useLoanRepaymentPreview(applicationId?: string) {
  return useQuery({
    queryKey: ['loans', 'repayment-preview', applicationId],
    enabled: Boolean(applicationId),
    queryFn: () =>
      requireApi(apiClient.get<LoanRepaymentPreview>(`/loans/applications/${applicationId}/repayment-preview`)),
  });
}

export function useAcceptRevisedTerms() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (applicationId: string) =>
      requireApi(apiClient.post<LoanApplication>(`/loans/applications/${applicationId}/accept-terms`)),
    onSuccess: (_, applicationId) => {
      queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.invalidateQueries({ queryKey: ['loans', 'repayment-preview', applicationId] });
    },
  });
}

export function useLoanRepaymentSchedule(loanId?: string) {
  return useQuery({
    queryKey: ['loans', 'repayment-schedule', loanId],
    enabled: Boolean(loanId),
    queryFn: () => requireApi(apiClient.get<CustomerRepaymentSchedule>(`/loans/${loanId}/repayment-schedule`)),
  });
}

export function useSchedule(loanId?: string) {
  return useLoanRepaymentSchedule(loanId);
}

export function useMyPayments() {
  return useQuery({
    queryKey: ['payments', 'me'],
    queryFn: async () => {
      const payload = await requireApi(apiClient.get<PaymentRecord[] | { data: PaymentRecord[] }>('/payments/me'));
      return Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
    },
  });
}

export function usePayment(id?: string) {
  return useQuery({
    queryKey: ['payments', id],
    enabled: Boolean(id),
    queryFn: () => requireApi(apiClient.get<PaymentRecord>(`/payments/${id}`)),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && ['INITIATED', 'PENDING', 'PROCESSING', 'AWAITING_CONFIRMATION'].includes(status) ? 2000 : false;
    },
  });
}

export function useCreateRepaymentPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { loanId: string; installmentNumber: number; idempotencyKey?: string }) =>
      requireApi(apiClient.post<PaymentRecord>('/payments/create', body)),
    onSuccess: (payment) => {
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.setQueryData(['payments', payment.id], payment);
    },
  });
}

export function useVerifyRepaymentPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      paymentId,
      ...body
    }: {
      paymentId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }) => requireApi(apiClient.post<PaymentRecord>(`/payments/${paymentId}/verify`, body)),
    onSuccess: (payment) => {
      queryClient.setQueryData(['payments', payment.id], payment);
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useMyNotifications() {
  return useQuery({
    queryKey: ['notifications', 'me'],
    queryFn: async (): Promise<PaginatedNotifications> => {
      const payload = await requireApi(
        apiClient.get<PaginatedNotifications | NotificationRecord[]>('/notifications'),
      );
      if (Array.isArray(payload)) {
        return {
          data: payload,
          unreadCount: 0,
          total: payload.length,
          page: 1,
          limit: payload.length,
          totalPages: 1,
        };
      }
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      return {
        data: rows,
        unreadCount: Number(payload?.unreadCount) || 0,
        total: Number(payload?.total) || rows.length,
        page: Number(payload?.page) || 1,
        limit: Number(payload?.limit) || rows.length || 20,
        totalPages: Number(payload?.totalPages) || 1,
      };
    },
    // New notifications appear without a page refresh.
    refetchInterval: 30_000,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => requireApi(apiClient.patch(`/notifications/${id}/read`)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => requireApi(apiClient.post<{ updated: number }>('/notifications/read-all')),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useMyReferral() {
  return useQuery({
    queryKey: ['referrals', 'me'],
    queryFn: () => requireApi(apiClient.get<ReferralMe>('/referrals/me')),
  });
}

export function useValidateReferral() {
  return useMutation({
    mutationFn: (code: string) =>
      requireApi(apiClient.post<{ valid: boolean; reason?: string }>('/referrals/validate', { code })),
  });
}

export function useCustomerProfile() {
  return useQuery({
    queryKey: ['customers', 'me'],
    queryFn: () => requireApi(apiClient.get<CustomerProfile>('/customers/me')),
  });
}

export function useUpdateCustomerProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, string | undefined>) =>
      requireApi(apiClient.patch<CustomerProfile>('/customers/me', body)),
    onSuccess: (data) => {
      queryClient.setQueryData(['customers', 'me'], data);
      void queryClient.invalidateQueries({ queryKey: ['kyc'] });
    },
  });
}

// ─── Commissions ─────────────────────────────────────────────────────────

export interface CommissionSummary {
  qualifyingReferrals: number;
  tier: { label: string; maxAmount: number };
  currentSlab: { minCount: number; maxCount: number | null; percentBps: number } | null;
  nextSlab: {
    minCount: number;
    maxCount: number | null;
    percentBps: number;
    referralsToUnlock: number;
  } | null;
  totals: { accrued: string; approved: string; onHold: string; paid: string; reversed: string };
  counts: { accrued: number; approved: number; onHold: number; paid: number; reversed: number };
}

export interface CommissionLedgerRow {
  id: string;
  transactionDate: string;
  commissionEarned: string;
  interestInThisEvent: string;
  percentApplied: string;
  payoutStatus: 'ACCRUED' | 'APPROVED' | 'ON_HOLD' | 'PAID' | 'REVERSED' | 'FAILED';
  methodUsed: 'REFERRAL_COUNT' | 'INTEREST_INCOME' | 'COMBINED';
  refereeMasked: string | null;
}

export interface CommissionLedgerResponse {
  total: number;
  limit: number;
  offset: number;
  rows: CommissionLedgerRow[];
}

export interface CommissionPayoutRow {
  id: string;
  amount: string;
  status: 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'CANCELLED';
  initiatedAt: string;
  paidAt: string | null;
  externalRef: string | null;
}

export function useCommissionSummary() {
  return useQuery({
    queryKey: ['commissions', 'me', 'summary'],
    queryFn: () => requireApi(apiClient.get<CommissionSummary>('/commissions/me/summary')),
  });
}

export function useCommissionLedger(params: { limit?: number; offset?: number } = {}) {
  const qs = new URLSearchParams();
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset) qs.set('offset', String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return useQuery({
    queryKey: ['commissions', 'me', 'ledger', params.limit ?? 25, params.offset ?? 0],
    queryFn: () => requireApi(apiClient.get<CommissionLedgerResponse>(`/commissions/me/ledger${suffix}`)),
  });
}

export function useCommissionPayouts() {
  return useQuery({
    queryKey: ['commissions', 'me', 'payouts'],
    queryFn: () => requireApi(apiClient.get<CommissionPayoutRow[]>('/commissions/me/payouts')),
  });
}
