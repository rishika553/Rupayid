import { BadRequestException } from '@nestjs/common';
import { DEFAULT_REFERRAL_TIERS, FUNDS_SUCCESS_CONDITIONS, loadReferralTiers, parseReferralTiers, refereeSuccessWhere, referralTierForCount } from './referral-tiers';
import { DEFAULT_REFERRAL_MILESTONES, ReferralsService, parseReferralMilestones } from './referrals.service';

function setup(settings: Record<string, unknown> = {}) {
  const prisma = {
    systemSetting: {
      findUnique: jest.fn(({ where }: { where: { key: string } }) =>
        Promise.resolve(where.key in settings ? { key: where.key, value: settings[where.key] } : null),
      ),
      upsert: jest.fn(),
    },
    auditLog: { create: jest.fn() },
    referral: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma, service: new ReferralsService(prisma as never, { log: jest.fn() } as never) };
}

describe('referral settings parsing', () => {
  it('accepts and sorts a valid milestone list', () => {
    expect(parseReferralMilestones([{ referrals: 3, reward: 8000 }, { referrals: 1, reward: 2000 }])).toEqual([
      { referrals: 1, reward: 2000 },
      { referrals: 3, reward: 8000 },
    ]);
  });
  it.each([
    [[]],
    [[{ referrals: 0, reward: 100 }]],
    [[{ referrals: 1.5, reward: 100 }]],
    [[{ referrals: 1, reward: 0 }]],
    [[{ referrals: 1, reward: 100 }, { referrals: 1, reward: 200 }]],
    ['not json'],
  ])('rejects invalid milestones %j', (value) => {
    expect(parseReferralMilestones(value)).toBeNull();
  });
  it('requires funds tiers to start at zero referrals', () => {
    expect(parseReferralTiers([{ minReferrals: 1, maxAmount: 5000, label: 'A' }])).toBeNull();
    expect(parseReferralTiers([{ minReferrals: 0, maxAmount: 5000, label: 'A' }])).toEqual([
      { minReferrals: 0, maxAmount: 5000, label: 'A' },
    ]);
  });
  it('uses the admin tier table for the funds cap', async () => {
    const { prisma } = setup({
      'referral.funds_tiers': [
        { minReferrals: 0, maxAmount: 5000, label: 'Base' },
        { minReferrals: 2, maxAmount: 20000, label: 'Plus' },
      ],
    });
    const tiers = await loadReferralTiers(prisma as never);
    expect(referralTierForCount(1, tiers)).toMatchObject({ maxAmount: 5000, nextMilestone: { referralsNeeded: 1, maxAmount: 20000 } });
    expect(referralTierForCount(2, tiers).maxAmount).toBe(20000);
  });
  it('falls back to defaults when the stored table is broken', async () => {
    const { prisma } = setup({ 'referral.funds_tiers': 'garbage' });
    expect(await loadReferralTiers(prisma as never)).toBe(DEFAULT_REFERRAL_TIERS);
  });
});

describe('referral settings admin update', () => {
  it('serves the 2k/5k/8k defaults when nothing is configured', async () => {
    const { service } = setup();
    expect((await service.getSettings()).milestones).toEqual(DEFAULT_REFERRAL_MILESTONES);
  });
  it('rejects bad input without writing anything', async () => {
    const { service, prisma } = setup();
    await expect(service.updateSettings({ milestones: [{ referrals: 0, reward: 1 }] }, 'admin'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateSettings({ fundsTiers: [{ minReferrals: 1, maxAmount: 1, label: 'x' }] }, 'admin'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateSettings({}, 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.systemSetting.upsert).not.toHaveBeenCalled();
  });
  it('stores the funds rule for customers who joined with a code', async () => {
    const { service, prisma } = setup();
    expect((await service.getSettings()).fundsRule).toEqual({ baseAmount: 10000, perReferralAmount: 5000 });
    await expect(service.updateSettings({ fundsRule: { baseAmount: 0, perReferralAmount: 5000 } }, 'admin')).rejects.toBeInstanceOf(BadRequestException);
    await service.updateSettings({ fundsRule: { baseAmount: 12000, perReferralAmount: 6000 } }, 'admin');
    expect(prisma.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { key: 'referral.funds_rule' } }));
  });
  it('stores new milestones and audits the previous value', async () => {
    const { service, prisma } = setup();
    const next = [{ referrals: 1, reward: 2500 }];
    await service.updateSettings({ milestones: next }, 'admin-1');
    expect(prisma.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'referral.milestones' },
      update: expect.objectContaining({ value: next, updatedById: 'admin-1' }),
    }));
    expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        actionType: 'SETTING_CHANGED',
        diffSummary: { milestones: { from: DEFAULT_REFERRAL_MILESTONES, to: next } },
      }),
    }));
  });
});

describe('reward success conditions stay separate from funds limits', () => {
  it('validates the conditions and the per-referral reward', async () => {
    const { service, prisma } = setup();
    await expect(service.updateSettings({ successConditions: { kycApproved: 'yes' } }, 'admin')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateSettings({ rewardPerReferral: -5 }, 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.systemSetting.upsert).not.toHaveBeenCalled();
    await service.updateSettings({ rewardPerReferral: 1500, successConditions: { kycApproved: true, fundsDisbursed: true, firstEmiPaid: false } }, 'admin');
    expect(prisma.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { key: 'referral.reward_per_referral' } }));
    expect(prisma.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { key: 'referral.success_conditions' } }));
    expect(prisma.systemSetting.upsert).not.toHaveBeenCalledWith(expect.objectContaining({ where: { key: 'referral.funds_tiers' } }));
  });

  it('funds-limit count needs only the friend’s approved KYC', () => {
    const where = refereeSuccessWhere(FUNDS_SUCCESS_CONDITIONS);
    expect(where).toMatchObject({ kycApplications: { some: { status: 'APPROVED' } } });
    expect(where).not.toHaveProperty('loanApplications');
    const strict = refereeSuccessWhere({ kycApproved: true, fundsDisbursed: true, firstEmiPaid: true });
    expect(strict).toMatchObject({
      loanApplications: { some: { disbursements: expect.anything(), repaymentSchedule: expect.anything() } },
    });
    const looser = refereeSuccessWhere({ kycApproved: true, fundsDisbursed: false, firstEmiPaid: false });
    expect(looser).not.toHaveProperty('loanApplications');
  });

  it('rewards follow the admin conditions when checking a referral', async () => {
    const { service, prisma } = setup({ 'referral.success_conditions': { kycApproved: true, fundsDisbursed: false, firstEmiPaid: false } });
    Object.assign(prisma, {
      kycApplication: { findFirst: jest.fn().mockResolvedValue({ id: 'kyc' }) },
      loanDisbursement: { findFirst: jest.fn().mockResolvedValue(null) },
      repaymentSchedule: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    Object.assign(prisma.referral, {
      findUnique: jest.fn().mockResolvedValue({
        id: 'r1', referrerId: 'a', refereeId: 'b', status: 'ACCEPTED', paidAt: null, rewardAmount: null,
        referrer: null, referee: { id: 'b', status: 'ACTIVE' },
      }),
    });
    expect(await service.getReferralRewardEligibility('r1')).toMatchObject({ eligible: true, reason: null });
  });
});

describe('wallet', () => {
  it('counts only credited or approved money as available and keeps pending separate', async () => {
    const { Prisma } = await import('@prisma/client');
    const d = (v: string) => new Prisma.Decimal(v);
    const { service, prisma } = setup({ 'referral.reward_per_referral': 1000 });
    Object.assign(prisma.referral, {
      findMany: jest
        .fn()
        .mockResolvedValueOnce([{ id: 'r1', rewardAmount: d('2000'), paidAt: new Date('2026-12-01'), referee: { firstName: 'Asha' } }])
        .mockResolvedValueOnce([
          { id: 'r1', paidAt: new Date(), rewardAmount: d('2000'), referee: { status: 'ACTIVE' } },
          { id: 'r2', paidAt: null, rewardAmount: null, referee: { status: 'ACTIVE' } },
        ])
        .mockResolvedValueOnce([{ id: 'r2' }]),
    });
    Object.assign(prisma, {
      commissionEntry: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'c1', commissionEarned: d('300'), payoutStatus: 'APPROVED', transactionDate: new Date('2026-12-02') },
          { id: 'c2', commissionEarned: d('100'), payoutStatus: 'ACCRUED', transactionDate: new Date('2026-12-03') },
          { id: 'c3', commissionEarned: d('500'), payoutStatus: 'PAID', transactionDate: new Date('2026-11-01') },
        ]),
      },
      commissionPayout: {
        findMany: jest.fn().mockResolvedValue([{ id: 'p1', amount: d('500'), status: 'PAID', initiatedAt: new Date('2026-11-02'), paidAt: new Date('2026-11-03') }]),
      },
      membershipReward: { findMany: jest.fn().mockResolvedValue([]) },
      kycApplication: {
        findFirst: jest.fn().mockResolvedValue({
          status: 'APPROVED',
          reviewedAt: new Date('2026-10-01'),
          details: { accountHolderName: 'A', bankName: 'SBI', accountLastFour: '000012341234', ifsc: 'SBIN0000001', accountType: 'SAVINGS', bankVerifiedAt: null },
        }),
      },
    });
    const wallet = await service.getWallet('user-1');
    expect(wallet).toMatchObject({
      availableBalance: '2300.00',
      pendingBalance: '100.00',
      paidOut: '500.00',
      referralRewards: { creditedTotal: '2000.00', creditedCount: 1, awaitingCreditCount: 1, awaitingCreditEstimate: '1000.00' },
      // Approved KYC alone is not a bank check.
      bank: { accountLastFour: '1234', verified: false, verificationStatus: 'NOT_VERIFIED' },
    });
    expect(wallet.transactions[0]).toMatchObject({ type: 'COMMISSION', status: 'ACCRUED' });
    expect(wallet.transactions.find((t) => t.type === 'PAYOUT')).toMatchObject({ direction: 'OUT', amount: '500.00' });
  });
});
