import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AdminLoanDetail } from '@/lib/admin-api-client';
import { PayoutCard } from './payout-card';

const mocks = vi.hoisted(() => ({ reveal: vi.fn(), verify: vi.fn(), start: vi.fn(), toast: vi.fn() }));
vi.mock('@/lib/admin-api-client', () => ({
  adminApiClient: { beneficiaryReveal: mocks.reveal, beneficiaryVerify: mocks.verify, disbursementInitiate: mocks.start },
  requireAdminApi: (promise: unknown) => promise,
}));
vi.mock('@/components/ui/toaster', () => ({ useToast: () => ({ toast: mocks.toast }) }));

function mount(payout: Partial<AdminLoanDetail['payout']> = {}, verified = true) {
  const loan = {
    id: 'loan-1',
    applicationNumber: 'RA-2026-000012',
    customer: { name: 'Asha' },
    approval: { approvedAmount: '5000.00' },
    payout: {
      beneficiary: {
        accountHolderName: 'Asha Rao', bankName: 'SBI', ifsc: 'SBIN0000001', accountType: 'SAVINGS', accountLastFour: '9012',
        verification: verified ? { verifiedAt: '2026-12-24T00:00:00Z', method: 'PENNY_DROP', reference: 'UTR1' } : null,
      },
      blockedReason: null, canRevealAccount: true, ...payout,
    },
  } as unknown as AdminLoanDetail;
  render(<QueryClientProvider client={new QueryClient()}><PayoutCard loan={loan} canStart /></QueryClientProvider>);
}
beforeEach(() => {
  mocks.reveal.mockReset().mockResolvedValue({ accountNumber: '123456789012' });
  mocks.verify.mockReset().mockResolvedValue({});
  mocks.start.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

test('masks the account until a finance admin reveals it', async () => {
  mount();
  expect(screen.getByText(/•••• 9012/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Reveal'));
  expect(await screen.findByText('123456789012')).toBeInTheDocument();
});

test('starts the payout only after the confirmation is ticked', async () => {
  mount();
  fireEvent.click(screen.getByText('Review NEFT payout'));
  const confirm = await screen.findByText(/Start payout of/);
  expect(confirm).toBeDisabled();
  expect(mocks.start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(confirm);
  await waitFor(() => expect(mocks.start).toHaveBeenCalledWith({ loanApplicationId: 'loan-1', amount: 5000, method: 'NEFT' }));
});

test('blocks an unverified account and hides reveal from other admins', () => {
  mount({ blockedReason: 'The bank account is not verified yet.', canRevealAccount: false }, false);
  expect(screen.getByText('Bank account not verified')).toBeInTheDocument();
  expect(screen.getByText('Review NEFT payout')).toBeDisabled();
  expect(screen.queryByText('Reveal')).toBeNull();
  expect(screen.queryByText('Mark as verified')).toBeNull();
});
