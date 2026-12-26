import { Share } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import ReferralScreen from '../../app/(app)/referral';

jest.mock('react-native-safe-area-context', () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  SafeAreaView: require('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
let mockStats: Record<string, unknown> = { total: 1, pending: 1, converted: 0 };
let mockProgress: Record<string, unknown> = {};
let mockReferred: Array<Record<string, unknown>> = [];
jest.mock('../hooks/use-customer-data', () => ({
  useMyReferral: () => ({ data: { code: 'RAP-ABCDEFGH', referred: mockReferred, progress: mockProgress } }),
  useReferralMilestones: () => ({ data: { rewardPerReferral: 1500, successConditions: { kycApproved: true, fundsDisbursed: false, firstEmiPaid: false }, milestones: [], convertedCount: 0, earnedRewards: '0.00' } }),
}));
jest.mock('../hooks/use-referrals', () => ({
  useReferralStatistics: () => ({ data: mockStats }),
}));

beforeEach(() => {
  mockStats = { total: 1, pending: 1, converted: 0 };
  mockReferred = [];
  mockProgress = {
    total: 3, successful: 1, pending: 2, inactive: 0, limitBasis: 'REFERRAL_CODE',
    currentLimit: 15000, unlockedAmount: 5000, nextLimit: { referralsNeeded: 1, maxAmount: 20000 },
  };
});
test('shows referral code and statistics', async () => {
  await render(<ReferralScreen />);
  expect(screen.getByText('RAP-ABCDEFGH')).toBeTruthy();
  expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);
  expect(screen.getByText('Total referrals')).toBeTruthy();
});
test('shows earned, approved and pending rewards and readable signup states', async () => {
  mockStats = {
    total: 1, pending: 1, contacted: 0, converted: 0, rejected: 0,
    signups: 2, totalReferrals: 3, successful: 1,
    rewards: { earnedAmount: '2000.00', earnedCount: 1, approvedCount: 0, pendingCount: 1 },
  };
  mockReferred = [
    { id: 'p', firstName: 'Paid', lastName: 'Friend', mobile: '9876543210', stage: 'SUCCESSFUL', createdAt: '2026-11-01T00:00:00Z', status: 'CONVERTED', rewardState: 'CREDITED', rewardAmount: '2000.00' },
    { id: 'n', firstName: 'New', lastName: '', mobile: null, stage: 'REGISTERED', createdAt: '2026-11-02T00:00:00Z', status: 'ACCEPTED', rewardState: 'PENDING', rewardAmount: null },
  ];
  await render(<ReferralScreen />);
  expect(screen.getByText('3')).toBeTruthy();
  expect(screen.getByText('Your rewards')).toBeTruthy();
  expect(screen.getAllByText('₹2,000').length).toBeGreaterThan(0);
  expect(screen.getByText('₹2,000 reward credited')).toBeTruthy();
  expect(screen.getByText('Reward pending')).toBeTruthy();
  expect(screen.getByText('₹1,500')).toBeTruthy();
  expect(screen.getByText(/once your friend completes KYC\. Rewards/)).toBeTruthy();
});
test('shows real names, mobile numbers and stages, and has no manual refer form', async () => {
  mockReferred = [
    { id: 'p', firstName: 'Paid', lastName: 'Friend', mobile: '9876543210', stage: 'SUCCESSFUL', createdAt: '2026-11-01T00:00:00Z', status: 'CONVERTED', rewardState: 'CREDITED', rewardAmount: '2000.00' },
  ];
  await render(<ReferralScreen />);
  expect(screen.queryByText('Refer someone you know')).toBeNull();
  expect(screen.queryByLabelText('Full name')).toBeNull();
  expect(screen.queryByLabelText('Mobile number')).toBeNull();
  expect(screen.queryByText('Referral history')).toBeNull();
  expect(screen.getByText('Paid Friend')).toBeTruthy();
  expect(screen.getByText('Mobile: 9876543210')).toBeTruthy();
  expect(screen.getByText('Successful Referral')).toBeTruthy();
  expect(screen.queryByText('Friend 1')).toBeNull();
});
test('handles a friend without a mobile number, and an empty list', async () => {
  mockReferred = [
    { id: 'n', firstName: 'New', lastName: '', mobile: null, stage: 'REGISTERED', createdAt: '2026-11-02T00:00:00Z', status: 'ACCEPTED', rewardState: 'PENDING', rewardAmount: null },
  ];
  const view = await render(<ReferralScreen />);
  expect(screen.getByText('New')).toBeTruthy();
  expect(screen.getByText('Mobile: Not added yet')).toBeTruthy();
  expect(screen.getByText('Registered')).toBeTruthy();
  mockReferred = [];
  await view.rerender(<ReferralScreen />);
  expect(screen.getByText('No referrals yet')).toBeTruthy();
});
test('opens native sharing with the existing referral code', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  await render(<ReferralScreen />);
  await fireEvent.press(screen.getByText('More sharing options'));

  expect(share).toHaveBeenCalledWith({
    message: 'Join RupayAid with my referral code RAP-ABCDEFGH\nhttps://rupayaidwebappp.vercel.app/login?ref=RAP-ABCDEFGH',
  });
  share.mockRestore();
});
