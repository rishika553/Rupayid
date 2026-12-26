import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { CommissionService } from './commission.service';
import { customerFundsLimit } from '../referrals/referral-tiers';

/** First name plus initial; the last name is optional. */
function maskedName(person: { firstName: string; lastName: string }) {
  return person.lastName ? `${person.firstName} ${person.lastName.charAt(0)}.` : person.firstName;
}

@ApiTags('commissions')
@ApiBearerAuth()
@Controller('commissions/me')
export class CommissionCustomerController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commission: CommissionService,
  ) {}

  @Get('summary')
  @ApiOperation({ summary: 'Headline totals + current-tier context for the signed-in customer' })
  async summary(@CurrentUser('id') userId: string) {
    const [grouped, qualifying, policy] = await Promise.all([
      this.prisma.commissionEntry.groupBy({
        by: ['payoutStatus'],
        where: { referrerId: userId },
        _sum: { commissionEarned: true },
        _count: true,
      }),
      this.commission.countQualifyingReferrals(this.prisma, userId),
      this.commission.readActivePolicy(),
    ]);
    const buckets: Record<string, { total: string; count: number }> = {};
    for (const row of grouped) {
      buckets[row.payoutStatus] = {
        total: (row._sum.commissionEarned ?? new Prisma.Decimal(0)).toFixed(2),
        count: row._count,
      };
    }
    const limit = await customerFundsLimit(this.prisma, userId);

    const activeSlab = policy
      ? policy.referralSlabs
          .filter((s) => s.isActive)
          .find((s) => qualifying >= s.minCount && (s.maxCount === null || qualifying <= s.maxCount))
      : null;
    const nextSlab = policy
      ? policy.referralSlabs
          .filter((s) => s.isActive && s.minCount > qualifying)
          .sort((a, b) => a.minCount - b.minCount)[0] ?? null
      : null;

    return {
      qualifyingReferrals: qualifying,
      tier: { label: limit.label, maxAmount: limit.maxAmount },
      currentSlab: activeSlab
        ? { minCount: activeSlab.minCount, maxCount: activeSlab.maxCount, percentBps: activeSlab.percentBps }
        : null,
      nextSlab: nextSlab
        ? {
            minCount: nextSlab.minCount,
            maxCount: nextSlab.maxCount,
            percentBps: nextSlab.percentBps,
            referralsToUnlock: nextSlab.minCount - qualifying,
          }
        : null,
      totals: {
        accrued: buckets['ACCRUED']?.total ?? '0.00',
        approved: buckets['APPROVED']?.total ?? '0.00',
        onHold: buckets['ON_HOLD']?.total ?? '0.00',
        paid: buckets['PAID']?.total ?? '0.00',
        reversed: buckets['REVERSED']?.total ?? '0.00',
      },
      counts: {
        accrued: buckets['ACCRUED']?.count ?? 0,
        approved: buckets['APPROVED']?.count ?? 0,
        onHold: buckets['ON_HOLD']?.count ?? 0,
        paid: buckets['PAID']?.count ?? 0,
        reversed: buckets['REVERSED']?.count ?? 0,
      },
    };
  }

  @Get('ledger')
  @ApiOperation({ summary: 'Paginated commission entries for the signed-in customer' })
  async ledger(@CurrentUser('id') userId: string, @Query('limit') limit?: string, @Query('offset') offset?: string) {
    const take = Math.min(100, Math.max(1, Number(limit) || 25));
    const skip = Math.max(0, Number(offset) || 0);
    const [total, rows] = await Promise.all([
      this.prisma.commissionEntry.count({ where: { referrerId: userId } }),
      this.prisma.commissionEntry.findMany({
        where: { referrerId: userId },
        orderBy: { transactionDate: 'desc' },
        take,
        skip,
        select: {
          id: true,
          transactionDate: true,
          commissionEarned: true,
          interestInThisEvent: true,
          percentBpsApplied: true,
          payoutStatus: true,
          methodUsed: true,
          referee: { select: { firstName: true, lastName: true } },
        },
      }),
    ]);
    return {
      total,
      limit: take,
      offset: skip,
      rows: rows.map((r) => ({
        id: r.id,
        transactionDate: r.transactionDate.toISOString(),
        commissionEarned: r.commissionEarned.toFixed(2),
        interestInThisEvent: r.interestInThisEvent.toFixed(2),
        percentApplied: (r.percentBpsApplied / 100).toFixed(2),
        payoutStatus: r.payoutStatus,
        methodUsed: r.methodUsed,
        // Redact referee name to first name + initial for privacy
        refereeMasked: r.referee ? maskedName(r.referee) : null,
      })),
    };
  }

  @Get('payouts')
  @ApiOperation({ summary: 'Payout history for the signed-in customer' })
  async payouts(@CurrentUser('id') userId: string) {
    const rows = await this.prisma.commissionPayout.findMany({
      where: { referrerId: userId },
      orderBy: { initiatedAt: 'desc' },
      select: {
        id: true,
        amount: true,
        status: true,
        initiatedAt: true,
        paidAt: true,
        externalRef: true,
      },
    });
    return rows.map((r) => ({
      id: r.id,
      amount: r.amount.toFixed(2),
      status: r.status,
      initiatedAt: r.initiatedAt.toISOString(),
      paidAt: r.paidAt?.toISOString() ?? null,
      externalRef: r.externalRef,
    }));
  }

  @Get('rewards')
  @ApiOperation({ summary: 'Membership rewards for the signed-in customer' })
  async rewards(@CurrentUser('id') userId: string) {
    const rows = await this.prisma.membershipReward.findMany({
      where: { referrerId: userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        rewardAmount: true,
        status: true,
        createdAt: true,
        paidAt: true,
        referee: { select: { firstName: true, lastName: true } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      rewardAmount: r.rewardAmount.toFixed(2),
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      paidAt: r.paidAt?.toISOString() ?? null,
      refereeMasked: r.referee ? maskedName(r.referee) : null,
    }));
  }
}
