import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import AdminReferralSettingsPage from './page';

const mocks = vi.hoisted(() => ({ settings: vi.fn(), save: vi.fn(), toast: vi.fn() }));
vi.mock('@/lib/admin-api-client', () => ({
  adminApiClient: { referralSettings: mocks.settings, referralSettingsUpdate: mocks.save },
  requireAdminApi: (promise: unknown) => promise,
}));
vi.mock('@/components/ui/toaster', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: unknown; href: string }) => <a href={href}>{children as never}</a> }));

const settings = {
  milestones: [{ referrals: 1, reward: 2000 }, { referrals: 2, reward: 5000 }, { referrals: 3, reward: 8000 }],
  fundsRule: { baseAmount: 10000, perReferralAmount: 5000 },
  fundsTiers: [{ minReferrals: 0, maxAmount: 10000, label: 'Starter' }],
  rewardPerReferral: null,
  successConditions: { kycApproved: true, fundsDisbursed: true, firstEmiPaid: true },
};
function mount() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <AdminReferralSettingsPage />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  mocks.settings.mockReset().mockResolvedValue(settings);
  mocks.save.mockReset().mockImplementation(async (body: object) => ({ ...settings, ...body }));
});
afterEach(cleanup);

test('edits milestone targets and rewards without touching funds limits', async () => {
  mount();
  fireEvent.change(await screen.findByLabelText('Milestone 1 reward'), { target: { value: '2500' } });
  fireEvent.change(screen.getByLabelText('Milestone 3 referrals'), { target: { value: '5' } });
  fireEvent.click(screen.getByText('Save milestones'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({
    milestones: [{ referrals: 1, reward: 2500 }, { referrals: 2, reward: 5000 }, { referrals: 5, reward: 8000 }],
  }));
});

test('sets a reward per referral and changes the success conditions', async () => {
  mount();
  fireEvent.change(await screen.findByLabelText('Amount (₹)'), { target: { value: '1500' } });
  fireEvent.click(screen.getByText('Save reward'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ rewardPerReferral: 1500 }));
  fireEvent.click(screen.getByLabelText(/first EMI/));
  fireEvent.click(screen.getByText('Save conditions'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({
    successConditions: { kycApproved: true, fundsDisbursed: true, firstEmiPaid: false },
  }));
});

test('changes the starting limit and the amount added per referral', async () => {
  mount();
  fireEvent.change(await screen.findByLabelText('Starting limit (₹)'), { target: { value: '12000' } });
  fireEvent.click(screen.getByText('Save eligibility'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ fundsRule: { baseAmount: 12000, perReferralAmount: 5000 } }));
  fireEvent.change(screen.getByLabelText('Starting limit (₹)'), { target: { value: '0' } });
  expect(screen.getByText('Save eligibility')).toBeDisabled();
});

test('blocks duplicate milestone targets', async () => {
  mount();
  fireEvent.change(await screen.findByLabelText('Milestone 2 referrals'), { target: { value: '1' } });
  expect(screen.getByText('Each referral target can appear only once.')).toBeInTheDocument();
  expect(screen.getByText('Save milestones')).toBeDisabled();
});

test('edits the funds limit per successful referral count', async () => {
  mount();
  fireEvent.click(await screen.findByText('Add row'));
  fireEvent.change(screen.getByLabelText('Tier 2 referrals'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Tier 2 maximum'), { target: { value: '15000' } });
  fireEvent.change(screen.getByLabelText('Tier 1 maximum'), { target: { value: '0' } });
  fireEvent.click(screen.getByText('Save funds limits'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({
    fundsTiers: [
      { minReferrals: 0, maxAmount: 0, label: 'No successful referrals yet' },
      { minReferrals: 1, maxAmount: 15000, label: '1 successful referral' },
    ],
  }));
});

test('requires a 0-referral row in the funds limits', async () => {
  mount();
  fireEvent.change(await screen.findByLabelText('Tier 1 referrals'), { target: { value: '2' } });
  expect(screen.getByText(/Include a row for 0 referrals/)).toBeInTheDocument();
  expect(screen.getByText('Save funds limits')).toBeDisabled();
});
