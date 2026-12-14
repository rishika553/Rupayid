import { Prisma } from '@prisma/client';
import { MembershipService } from './membership.service';

function harness(overrides?: {
  enrollment?: Record<string, unknown> | null;
  referral?: Record<string, unknown> | null;
  policy?: Record<string, unknown> | null;
  existingReward?: Record<string, unknown> | null;
  phase?: Record<string, unknown> | null;
  approvedCount?: number;
}) {
  const createdRewards: Array<Record<string, unknown>> = [];
  const phaseRowsCreated: Array<Record<string, unknown>> = [];
  const phaseRowsUpdated: Array<Record<string, unknown>> = [];
  const tx = {
    membershipPhaseRow: {
      findFirst: jest.fn(async () => overrides?.phase ?? null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        phaseRowsCreated.push(data);
        return data;
      }),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        phaseRowsUpdated.push(data);
        return data;
      }),
    },
    membershipEnrollment: {
      findUnique: jest.fn(async () => overrides?.enrollment ?? null),
      count: jest.fn(async () => overrides?.approvedCount ?? 0),
    },
    referral: {
      findFirst: jest.fn(async () => overrides?.referral ?? null),
    },
    membershipRewardPolicy: {
      findFirst: jest.fn(async () => overrides?.policy ?? null),
    },
    membershipReward: {
      findUnique: jest.fn(async () => overrides?.existingReward ?? null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createdRewards.push(data);
        return { id: `mr-${createdRewards.length}`, ...data };
      }),
    },
  };
  const svc = new MembershipService({ membershipPhaseRow: tx.membershipPhaseRow, membershipEnrollment: tx.membershipEnrollment } as never);
  return { tx, svc, createdRewards, phaseRowsCreated, phaseRowsUpdated };
}

describe('MembershipService.onMembershipApproved', () => {
  it('returns null when enrollment is not APPROVED', async () => {
    const { tx, svc } = harness({
      enrollment: { id: 'e1', verificationStatus: 'PENDING', userId: 'u1', paymentId: 'p1', enrollmentFee: new Prisma.Decimal('365') },
    });
    expect(await svc.onMembershipApproved(tx as never, 'e1')).toBeNull();
  });

  it('returns null when referee was not referred', async () => {
    const { tx, svc } = harness({
      enrollment: { id: 'e1', verificationStatus: 'APPROVED', userId: 'u1', paymentId: 'p1', enrollmentFee: new Prisma.Decimal('365') },
      referral: null,
    });
    expect(await svc.onMembershipApproved(tx as never, 'e1')).toBeNull();
  });

  it('is idempotent via idempotencyKey = payment.id', async () => {
    const { tx, svc } = harness({
      enrollment: { id: 'e1', verificationStatus: 'APPROVED', userId: 'u1', paymentId: 'p1', enrollmentFee: new Prisma.Decimal('365') },
      referral: { id: 'r1', referrerId: 'ref1' },
      existingReward: { id: 'mr-existing' },
    });
    const result = await svc.onMembershipApproved(tx as never, 'e1');
    expect(result).toBe('mr-existing');
    expect(tx.membershipReward.create).not.toHaveBeenCalled();
  });

  it('generates a FIXED reward of ₹100', async () => {
    const { tx, svc, createdRewards } = harness({
      enrollment: { id: 'e1', verificationStatus: 'APPROVED', userId: 'u1', paymentId: 'p1', enrollmentFee: new Prisma.Decimal('365') },
      referral: { id: 'r1', referrerId: 'ref1' },
      policy: {
        id: 'pol1',
        version: 1,
        rewardType: 'FIXED',
        rewardAmount: new Prisma.Decimal('100'),
      },
    });
    const result = await svc.onMembershipApproved(tx as never, 'e1');
    expect(result).toBeTruthy();
    expect(createdRewards).toHaveLength(1);
    expect((createdRewards[0].rewardAmount as Prisma.Decimal).toFixed(2)).toBe('100.00');
    expect(createdRewards[0].status).toBe('PENDING');
    expect(createdRewards[0].idempotencyKey).toBe('p1');
  });

  it('generates a PERCENT reward (round DOWN to 2dp)', async () => {
    const { tx, svc, createdRewards } = harness({
      enrollment: { id: 'e1', verificationStatus: 'APPROVED', userId: 'u1', paymentId: 'p1', enrollmentFee: new Prisma.Decimal('365') },
      referral: { id: 'r1', referrerId: 'ref1' },
      policy: { id: 'pol1', version: 1, rewardType: 'PERCENT', rewardPercentBps: 1000 }, // 10%
    });
    await svc.onMembershipApproved(tx as never, 'e1');
    // 365 × 10% = 36.50 exactly
    expect((createdRewards[0].rewardAmount as Prisma.Decimal).toFixed(2)).toBe('36.50');
  });
});

describe('MembershipService.maybeTransitionPhase', () => {
  it('no-ops when current phase is already PHASE_2', async () => {
    const { tx, svc } = harness({
      phase: { id: 'ph1', phase: 'PHASE_2', thresholdCustomers: null },
    });
    expect(await svc.maybeTransitionPhase(tx as never)).toBe(false);
  });

  it('no-ops when threshold not yet met', async () => {
    const { tx, svc } = harness({
      phase: { id: 'ph1', phase: 'PHASE_1', thresholdCustomers: 100 },
      approvedCount: 99,
    });
    expect(await svc.maybeTransitionPhase(tx as never)).toBe(false);
  });

  it('transitions PHASE_1 → PHASE_2 at threshold', async () => {
    const { tx, svc, phaseRowsCreated, phaseRowsUpdated } = harness({
      phase: { id: 'ph1', phase: 'PHASE_1', thresholdCustomers: 100 },
      approvedCount: 100,
    });
    expect(await svc.maybeTransitionPhase(tx as never)).toBe(true);
    expect(phaseRowsUpdated).toHaveLength(1);
    expect(phaseRowsCreated).toHaveLength(1);
    expect(phaseRowsCreated[0].phase).toBe('PHASE_2');
  });
});
