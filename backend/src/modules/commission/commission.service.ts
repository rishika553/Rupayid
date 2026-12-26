import { Injectable, Logger } from '@nestjs/common';
import { LoanApplicationStatus, Prisma, ReferralStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { computeCommission, computeReversal } from './commission-engine';
import { PolicyFacts } from './commission-types';

type Tx = Prisma.TransactionClient;

const QUALIFYING_LOAN_STATUSES: LoanApplicationStatus[] = [
  LoanApplicationStatus.DISBURSED,
  LoanApplicationStatus.ACTIVE,
  LoanApplicationStatus.CLOSED,
];

const QUALIFYING_REFERRAL_STATUSES: ReferralStatus[] = [
  ReferralStatus.ACCEPTED,
  ReferralStatus.CONVERTED,
];

@Injectable()
export class CommissionService {
  private readonly logger = new Logger('Commission');

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Convenience: read the active policy without supplying a transaction.
   * Admin APIs and read-only summaries go through this path.
   */
  async readActivePolicy(asOf: Date = new Date()): Promise<PolicyFacts | null> {
    return this.getActivePolicy(this.prisma, asOf);
  }

  /**
   * Load the active policy for the given moment plus its slabs. Returns null
   * when no policy is live (commission accrual should be skipped in that case).
   */
  async getActivePolicy(client: Tx | PrismaService, asOf: Date): Promise<PolicyFacts | null> {
    const policy = await client.commissionPolicy.findFirst({
      where: {
        status: 'ACTIVE',
        OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: asOf } }],
        AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gt: asOf } }] }],
      },
      orderBy: { effectiveFrom: 'desc' },
      include: { referralSlabs: true, incomeSlabs: true },
    });
    if (!policy) return null;
    return {
      id: policy.id,
      version: policy.version,
      method: policy.method,
      combineFormula: policy.combineFormula,
      referralSlabs: policy.referralSlabs.map((s) => ({
        id: s.id,
        minCount: s.minCount,
        maxCount: s.maxCount,
        percentBps: s.percentBps,
        isActive: s.isActive,
      })),
      incomeSlabs: policy.incomeSlabs.map((s) => ({
        id: s.id,
        minAmount: s.minAmount,
        maxAmount: s.maxAmount,
        percentBps: s.percentBps,
        isActive: s.isActive,
      })),
    };
  }

  /**
   * Count qualifying referrals for a referrer per Q4:
   *   referral.status in {ACCEPTED, CONVERTED}
   *   AND referee has a LoanApplication in {DISBURSED, ACTIVE, CLOSED}
   * The excludeReferralId lets the caller count other referrals when evaluating
   * a specific event (not currently used — the current referral is already
   * qualifying by definition at evaluation time).
   */
  async countQualifyingReferrals(client: Tx | PrismaService, referrerId: string): Promise<number> {
    const rows = await client.referral.findMany({
      where: {
        referrerId,
        status: { in: QUALIFYING_REFERRAL_STATUSES },
        refereeId: { not: null },
      },
      select: {
        refereeId: true,
      },
    });
    if (rows.length === 0) return 0;

    const refereeIds = rows.map((r) => r.refereeId).filter((id): id is string => id !== null);
    if (refereeIds.length === 0) return 0;

    const withDisbursedLoan = await client.loanApplication.groupBy({
      by: ['userId'],
      where: {
        userId: { in: refereeIds },
        status: { in: QUALIFYING_LOAN_STATUSES },
      },
    });
    return withDisbursedLoan.length;
  }

  /**
   * Cumulative interest collected across all of a referee's loans, lifetime.
   * This is the fact used to pick an INTEREST_INCOME or COMBINED slab.
   */
  async cumulativeInterestForReferee(
    client: Tx | PrismaService,
    refereeId: string,
  ): Promise<Prisma.Decimal> {
    const result = await client.repayment.aggregate({
      where: {
        loanApplication: { userId: refereeId },
      },
      _sum: { interestAllocated: true },
    });
    return result._sum.interestAllocated ?? new Prisma.Decimal(0);
  }

  /**
   * Find the referral linking referrer → referee. Must exist and be qualifying,
   * else the caller should skip commission accrual.
   */
  async findQualifyingReferral(client: Tx | PrismaService, refereeId: string) {
    return client.referral.findFirst({
      where: {
        refereeId,
        status: { in: QUALIFYING_REFERRAL_STATUSES },
      },
    });
  }

  /**
   * Phase 3 hook (not yet wired): called inside the same transaction as
   * settleSuccessfulPayment, after Repayment.create. Returns the created
   * commission entry or null if no entry was generated (not qualifying,
   * policy off, zero interest, etc.).
   */
  async onInterestCollected(
    tx: Tx,
    input: {
      paymentId: string;
      refereeUserId: string;
      loanApplicationId: string;
      scheduleId: string | null;
      repaymentId: string;
      interestAllocated: Prisma.Decimal;
      transactionDate: Date;
    },
  ): Promise<string | null> {
    const interestAmount = new Prisma.Decimal(input.interestAllocated);
    if (interestAmount.lte(0)) return null;

    const existing = await tx.commissionEntry.findUnique({
      where: { idempotencyKey: input.paymentId },
      select: { id: true },
    });
    if (existing) {
      this.logger.debug(`Commission entry already exists for payment ${input.paymentId}`);
      return existing.id;
    }

    const referral = await this.findQualifyingReferral(tx, input.refereeUserId);
    if (!referral) return null;

    const policy = await this.getActivePolicy(tx, input.transactionDate);
    if (!policy) return null;

    const [qualifyingCount, cumulativeInterestPrev] = await Promise.all([
      this.countQualifyingReferrals(tx, referral.referrerId),
      this.cumulativeInterestForReferee(tx, input.refereeUserId),
    ]);

    // cumulativeInterestPrev includes the current repayment since we're inside
    // the same transaction as its create. Subtract to get "before this event",
    // which is what the FRD describes as the slab-selection basis.
    const cumulativeBefore = cumulativeInterestPrev.minus(interestAmount);
    const cumulativeAfter = cumulativeInterestPrev;

    const computation = computeCommission({
      policy,
      qualifyingReferralCount: qualifyingCount,
      cumulativeInterestForReferee: cumulativeBefore.lt(0) ? new Prisma.Decimal(0) : cumulativeBefore,
      interestInThisEvent: interestAmount,
    });
    if (!computation) return null;

    const totalPaidToDate = await tx.commissionEntry.aggregate({
      where: { referrerId: referral.referrerId },
      _sum: { commissionEarned: true },
    });
    const prevEarned = totalPaidToDate._sum.commissionEarned ?? new Prisma.Decimal(0);
    const totalEntitlementToDate = prevEarned.plus(computation.commissionEarned);

    const entry = await tx.commissionEntry.create({
      data: {
        idempotencyKey: input.paymentId,
        referrerId: referral.referrerId,
        refereeId: input.refereeUserId,
        referralId: referral.id,
        loanApplicationId: input.loanApplicationId,
        scheduleId: input.scheduleId,
        paymentId: input.paymentId,
        sourceRepaymentId: input.repaymentId,
        policyId: policy.id,
        policyVersion: policy.version,
        methodUsed: computation.methodUsed,
        referralSlabId: computation.referralSlabId,
        incomeSlabId: computation.incomeSlabId,
        percentBpsApplied: computation.effectiveBps,
        referralCountAtEvent: qualifyingCount,
        interestCollectedCumulative: cumulativeAfter,
        interestInThisEvent: interestAmount,
        commissionEarned: computation.commissionEarned,
        totalEntitlementToDate,
        payoutStatus: 'ACCRUED',
        transactionDate: input.transactionDate,
      },
    });

    this.logger.debug(
      `Accrued commission ${computation.commissionEarned.toFixed(2)} ` +
        `(${computation.effectiveBps}bps, method=${computation.methodUsed}) ` +
        `for referrer ${referral.referrerId}`,
    );

    return entry.id;
  }

  /**
   * Phase 3+ hook: handle interest reversal (refund/chargeback of interest
   * previously collected). Creates a negative-amount CommissionEntry linked
   * to the original via reversedEntryId. idempotencyKey derived from the
   * reversal payment id to prevent double-clawback.
   */
  async onInterestReversed(
    tx: Tx,
    input: {
      reversalPaymentId: string;
      originalPaymentId: string;
      reversedInterest: Prisma.Decimal | string | number;
      transactionDate: Date;
    },
  ): Promise<string | null> {
    const idempotencyKey = `reversal:${input.reversalPaymentId}`;
    const existing = await tx.commissionEntry.findUnique({
      where: { idempotencyKey },
      select: { id: true },
    });
    if (existing) return existing.id;

    const original = await tx.commissionEntry.findUnique({
      where: { idempotencyKey: input.originalPaymentId },
    });
    if (!original) return null;

    const clawback = computeReversal({
      originalCommission: original.commissionEarned,
      originalInterest: original.interestInThisEvent,
      reversedInterest: input.reversedInterest,
    });
    if (clawback.gte(0)) return null;

    const totals = await tx.commissionEntry.aggregate({
      where: { referrerId: original.referrerId },
      _sum: { commissionEarned: true },
    });
    const total = (totals._sum.commissionEarned ?? new Prisma.Decimal(0)).plus(clawback);

    const entry = await tx.commissionEntry.create({
      data: {
        idempotencyKey,
        referrerId: original.referrerId,
        refereeId: original.refereeId,
        referralId: original.referralId,
        loanApplicationId: original.loanApplicationId,
        scheduleId: original.scheduleId,
        paymentId: input.reversalPaymentId,
        policyId: original.policyId,
        policyVersion: original.policyVersion,
        methodUsed: original.methodUsed,
        referralSlabId: original.referralSlabId,
        incomeSlabId: original.incomeSlabId,
        percentBpsApplied: original.percentBpsApplied,
        referralCountAtEvent: original.referralCountAtEvent,
        interestCollectedCumulative: original.interestCollectedCumulative,
        interestInThisEvent: new Prisma.Decimal(input.reversedInterest).neg(),
        commissionEarned: clawback,
        totalEntitlementToDate: total,
        payoutStatus: 'REVERSED',
        transactionDate: input.transactionDate,
        reversedEntryId: original.id,
      },
    });

    return entry.id;
  }
}
