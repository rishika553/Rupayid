import { Injectable, Logger } from '@nestjs/common';
import { MembershipPhase, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;

@Injectable()
export class MembershipService {
  private readonly logger = new Logger('Membership');

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Current active phase row. Returns null if none configured.
   */
  async currentPhase(client: Tx | PrismaService = this.prisma) {
    return client.membershipPhaseRow.findFirst({
      where: { deactivatedAt: null },
      orderBy: { activatedAt: 'desc' },
    });
  }

  /**
   * Count approved Phase 1 enrollments (used to decide if the first-100
   * threshold has been reached).
   */
  async countApprovedPhase1(client: Tx | PrismaService = this.prisma): Promise<number> {
    return client.membershipEnrollment.count({
      where: { phase: 'PHASE_1', verificationStatus: 'APPROVED' },
    });
  }

  /**
   * Active membership reward policy (ACTIVE status, effective window).
   */
  async activeRewardPolicy(client: Tx | PrismaService = this.prisma, asOf: Date = new Date()) {
    return client.membershipRewardPolicy.findFirst({
      where: {
        status: 'ACTIVE',
        OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: asOf } }],
        AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gt: asOf } }] }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
  }

  /**
   * Phase 6 hook: called inside the settleSuccessfulPayment transaction when a
   * MEMBERSHIP_FEE payment succeeds. Attaches the payment to the enrollment
   * (so the admin can approve it later). Reward generation happens ONLY after
   * the admin approves — see `onMembershipApproved`.
   */
  async onMembershipPaid(
    tx: Tx,
    input: { paymentId: string; userId: string; amount: Prisma.Decimal },
  ): Promise<string | null> {
    const existing = await tx.membershipEnrollment.findUnique({
      where: { userId: input.userId },
    });
    const phase = (await this.currentPhase(tx))?.phase ?? MembershipPhase.PHASE_2;
    if (existing) {
      if (!existing.paymentId) {
        await tx.membershipEnrollment.update({
          where: { id: existing.id },
          data: { paymentId: input.paymentId, enrollmentFee: input.amount },
        });
      }
      return existing.id;
    }
    const enrollment = await tx.membershipEnrollment.create({
      data: {
        userId: input.userId,
        phase,
        enrollmentFee: input.amount,
        paymentId: input.paymentId,
        verificationStatus: 'PENDING',
      },
    });
    this.logger.debug(`Membership enrollment ${enrollment.id} created for ${input.userId}`);
    return enrollment.id;
  }

  /**
   * Called after admin approval. Generates a MembershipReward row for the
   * referrer (if one exists). Idempotent via idempotencyKey = enrollment.paymentId.
   */
  async onMembershipApproved(
    tx: Tx,
    enrollmentId: string,
  ): Promise<string | null> {
    const enrollment = await tx.membershipEnrollment.findUnique({
      where: { id: enrollmentId },
    });
    if (!enrollment || enrollment.verificationStatus !== 'APPROVED') return null;
    if (!enrollment.paymentId) return null;

    const referral = await tx.referral.findFirst({
      where: { refereeId: enrollment.userId },
    });
    if (!referral) return null;

    const idempotencyKey = enrollment.paymentId;
    const existing = await tx.membershipReward.findUnique({ where: { idempotencyKey } });
    if (existing) return existing.id;

    const policy = await this.activeRewardPolicy(tx);
    if (!policy) return null;

    let rewardAmount: Prisma.Decimal;
    if (policy.rewardType === 'FIXED') {
      if (!policy.rewardAmount) return null;
      rewardAmount = policy.rewardAmount;
    } else {
      if (!policy.rewardPercentBps) return null;
      rewardAmount = enrollment.enrollmentFee
        .mul(policy.rewardPercentBps)
        .div(10_000)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
    }
    if (rewardAmount.lte(0)) return null;

    const reward = await tx.membershipReward.create({
      data: {
        idempotencyKey,
        referrerId: referral.referrerId,
        refereeId: enrollment.userId,
        referralId: referral.id,
        rewardPolicyId: policy.id,
        rewardPolicyVersion: policy.version,
        rewardAmount,
        status: 'PENDING',
        sourcePaymentId: enrollment.paymentId,
      },
    });
    this.logger.debug(
      `Membership reward ${reward.id} generated (₹${rewardAmount.toFixed(2)}) for referrer ${referral.referrerId}`,
    );
    return reward.id;
  }

  /**
   * If Phase 1 approval count has crossed the threshold, transition the phase.
   * Called defensively after every approval. Idempotent — safely no-op if
   * threshold not met, or already in PHASE_2.
   */
  async maybeTransitionPhase(tx: Tx): Promise<boolean> {
    const current = await this.currentPhase(tx);
    if (!current || current.phase !== 'PHASE_1') return false;
    if (!current.thresholdCustomers) return false;
    const approved = await this.countApprovedPhase1(tx);
    if (approved < current.thresholdCustomers) return false;
    await tx.membershipPhaseRow.update({
      where: { id: current.id },
      data: { deactivatedAt: new Date() },
    });
    await tx.membershipPhaseRow.create({
      data: { phase: 'PHASE_2', thresholdCustomers: null },
    });
    this.logger.log(`Membership transitioned PHASE_1 → PHASE_2 after ${approved} approvals`);
    return true;
  }
}
