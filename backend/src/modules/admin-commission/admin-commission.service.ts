import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { CommissionEntryStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CommissionService } from '../commission/commission.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReferralsService } from '../referrals/referrals.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  BuildPayoutBatchDto,
  CommissionLedgerQueryDto,
  CreatePolicyDraftDto,
  CreditReferralRewardDto,
  HoldCommissionDto,
  MarkPayoutPaidDto,
  ReleaseCommissionDto,
} from './dto/admin-commission.dto';

const FINANCE_ROLES = new Set(['FINANCE_ADMIN']);

function requireFinance(adminId: string, roleNames: string[]): void {
  if (!roleNames.some((r) => FINANCE_ROLES.has(r))) {
    throw new ForbiddenException(`Admin ${adminId} does not have FINANCE_ADMIN`);
  }
}

@Injectable()
export class AdminCommissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly commission: CommissionService,
    private readonly referrals: ReferralsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  // ─── Manual referral reward credit ────────────────────────────────────────

  async previewReferralCredit(referralId: string) {
    const [eligibility, suggestedReward, conditions] = await Promise.all([
      this.referrals.getReferralRewardEligibility(referralId),
      this.referrals.loadRewardPerReferral(),
      this.referrals.loadSuccessConditions(),
    ]);
    return { ...eligibility, suggestedReward, conditions };
  }

  async listPendingReferralCredits(limit?: number) {
    return this.referrals.listEligibleForCredit(limit ?? 20);
  }

  async creditReferralReward(adminId: string, dto: CreditReferralRewardDto) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);
    const rewardAmount = Number(dto.rewardAmount);
    return this.referrals.creditReferralManually(
      dto.referralId,
      { rewardAmount, note: dto.note },
      adminId,
    );
  }

  private async finalizedAdminRoles(adminUserId: string): Promise<string[]> {
    const rows = await this.prisma.usersOnRoles.findMany({
      where: { userId: adminUserId },
      include: { role: true },
    });
    return rows.map((r) => r.role.name);
  }

  // ─── Dashboard ────────────────────────────────────────────────────────────

  async dashboard() {
    const [policy, totals, byStatus, last30] = await Promise.all([
      this.commission.readActivePolicy(),
      this.prisma.commissionEntry.aggregate({
        _sum: { commissionEarned: true },
        _count: true,
      }),
      this.prisma.commissionEntry.groupBy({
        by: ['payoutStatus'],
        _sum: { commissionEarned: true },
        _count: true,
      }),
      this.prisma.commissionEntry.findMany({
        where: {
          transactionDate: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
        },
        select: { transactionDate: true, commissionEarned: true, payoutStatus: true },
        orderBy: { transactionDate: 'asc' },
      }),
    ]);
    return {
      activePolicy: policy
        ? {
            id: policy.id,
            version: policy.version,
            method: policy.method,
            combineFormula: policy.combineFormula,
          }
        : null,
      totals: {
        count: totals._count,
        totalEarned: totals._sum.commissionEarned?.toFixed(2) ?? '0.00',
      },
      byStatus: byStatus.map((row) => ({
        status: row.payoutStatus,
        count: row._count,
        total: row._sum.commissionEarned?.toFixed(2) ?? '0.00',
      })),
      last30Days: last30.map((row) => ({
        date: row.transactionDate.toISOString(),
        amount: row.commissionEarned.toFixed(2),
        status: row.payoutStatus,
      })),
    };
  }

  // ─── Policy CRUD ──────────────────────────────────────────────────────────

  async listPolicies() {
    const policies = await this.prisma.commissionPolicy.findMany({
      orderBy: { version: 'desc' },
      include: { referralSlabs: true, incomeSlabs: true },
    });
    return policies;
  }

  async getPolicy(id: string) {
    const policy = await this.prisma.commissionPolicy.findUnique({
      where: { id },
      include: { referralSlabs: true, incomeSlabs: true, historySnapshots: true },
    });
    if (!policy) throw new NotFoundException('Policy not found');
    return policy;
  }

  async createDraft(adminId: string, dto: CreatePolicyDraftDto) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);

    const latest = await this.prisma.commissionPolicy.findFirst({
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const nextVersion = (latest?.version ?? 0) + 1;

    const policy = await this.prisma.commissionPolicy.create({
      data: {
        version: nextVersion,
        status: 'DRAFT',
        method: dto.method ?? 'REFERRAL_COUNT',
        combineFormula: dto.combineFormula ?? 'MULTIPLY',
        countWindow: dto.countWindow ?? 'LIFETIME',
        effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : null,
        notes: dto.notes,
        referralSlabs: {
          create: (dto.referralSlabs ?? []).map((s) => ({
            minCount: s.minCount,
            maxCount: s.maxCount ?? null,
            percentBps: s.percentBps,
          })),
        },
        incomeSlabs: {
          create: (dto.incomeSlabs ?? []).map((s) => ({
            minAmount: new Prisma.Decimal(s.minAmount),
            maxAmount: s.maxAmount ? new Prisma.Decimal(s.maxAmount) : null,
            percentBps: s.percentBps,
          })),
        },
      },
      include: { referralSlabs: true, incomeSlabs: true },
    });
    await this.audit.log({
      isActorAdmin: true,
      actionType: 'CREATE',
      entityType: 'CommissionPolicy',
      entityId: policy.id,
      eventCategory: 'commission',
      changedById: adminId,
      message: `Created commission policy draft v${policy.version}`,
    });
    return policy;
  }

  async publish(adminId: string, id: string) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);

    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.commissionPolicy.findUnique({
        where: { id },
        include: { referralSlabs: true, incomeSlabs: true },
      });
      if (!draft) throw new NotFoundException('Policy not found');
      if (draft.status !== 'DRAFT') {
        throw new BadRequestException(`Policy v${draft.version} is ${draft.status}, not DRAFT`);
      }
      const effectiveFrom = draft.effectiveFrom ?? new Date();
      // Retire the currently ACTIVE policy
      await tx.commissionPolicy.updateMany({
        where: { status: 'ACTIVE' },
        data: { status: 'RETIRED', effectiveTo: effectiveFrom },
      });
      const published = await tx.commissionPolicy.update({
        where: { id },
        data: {
          status: 'ACTIVE',
          effectiveFrom,
          publishedById: adminId,
          publishedAt: new Date(),
        },
        include: { referralSlabs: true, incomeSlabs: true },
      });
      await tx.commissionPolicyHistory.create({
        data: {
          policyId: published.id,
          version: published.version,
          snapshotJson: {
            method: published.method,
            combineFormula: published.combineFormula,
            countWindow: published.countWindow,
            referralSlabs: published.referralSlabs.map((s) => ({
              minCount: s.minCount,
              maxCount: s.maxCount,
              percentBps: s.percentBps,
            })),
            incomeSlabs: published.incomeSlabs.map((s) => ({
              minAmount: s.minAmount.toString(),
              maxAmount: s.maxAmount?.toString() ?? null,
              percentBps: s.percentBps,
            })),
          },
          publishedById: adminId,
          publishedAt: new Date(),
        },
      });
      await this.audit.log({
        isActorAdmin: true,
        actionType: 'COMMISSION_POLICY_PUBLISHED',
        entityType: 'CommissionPolicy',
        entityId: published.id,
        eventCategory: 'commission',
        changedById: adminId,
        message: `Published commission policy v${published.version}`,
      });
      return published;
    });
  }

  // ─── Ledger (commission_entries) ──────────────────────────────────────────

  async listLedger(query: CommissionLedgerQueryDto) {
    const where: Prisma.CommissionEntryWhereInput = {
      ...(query.referrerId ? { referrerId: query.referrerId } : {}),
      ...(query.refereeId ? { refereeId: query.refereeId } : {}),
      ...(query.status ? { payoutStatus: query.status } : {}),
    };
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const [rows, total] = await Promise.all([
      this.prisma.commissionEntry.findMany({
        where,
        orderBy: { transactionDate: 'desc' },
        take: limit,
        skip: offset,
        include: {
          referrer: { select: { id: true, firstName: true, lastName: true, email: true } },
          referee: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.commissionEntry.count({ where }),
    ]);
    return { total, limit, offset, rows };
  }

  async approve(adminId: string, entryId: string) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);

    const entry = await this.prisma.commissionEntry.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException('Commission entry not found');
    if (entry.payoutStatus !== CommissionEntryStatus.ACCRUED) {
      throw new BadRequestException(`Entry is ${entry.payoutStatus}, not ACCRUED`);
    }
    const updated = await this.prisma.commissionEntry.update({
      where: { id: entryId },
      data: { payoutStatus: 'APPROVED' },
    });
    await this.audit.log({
      isActorAdmin: true,
      actionType: 'COMMISSION_APPROVED',
      entityType: 'CommissionEntry',
      entityId: entryId,
      eventCategory: 'commission',
      changedById: adminId,
    });
    return updated;
  }

  async hold(adminId: string, entryId: string, dto: HoldCommissionDto) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);

    const entry = await this.prisma.commissionEntry.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException('Commission entry not found');
    if (entry.payoutStatus === CommissionEntryStatus.PAID || entry.payoutStatus === CommissionEntryStatus.REVERSED) {
      throw new BadRequestException(`Cannot hold an entry that is ${entry.payoutStatus}`);
    }
    const updated = await this.prisma.commissionEntry.update({
      where: { id: entryId },
      data: { payoutStatus: 'ON_HOLD', holdReason: dto.reason },
    });
    await this.audit.log({
      isActorAdmin: true,
      actionType: 'COMMISSION_HELD',
      entityType: 'CommissionEntry',
      entityId: entryId,
      eventCategory: 'commission',
      changedById: adminId,
      message: dto.reason,
    });
    return updated;
  }

  async release(adminId: string, entryId: string, dto: ReleaseCommissionDto) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);

    const entry = await this.prisma.commissionEntry.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException('Commission entry not found');
    if (entry.payoutStatus !== CommissionEntryStatus.ON_HOLD) {
      throw new BadRequestException(`Entry is ${entry.payoutStatus}, not ON_HOLD`);
    }
    const updated = await this.prisma.commissionEntry.update({
      where: { id: entryId },
      data: { payoutStatus: 'APPROVED', holdReason: null },
    });
    await this.audit.log({
      isActorAdmin: true,
      actionType: 'COMMISSION_APPROVED',
      entityType: 'CommissionEntry',
      entityId: entryId,
      eventCategory: 'commission',
      changedById: adminId,
      message: dto.notes,
    });
    return updated;
  }

  // ─── Payouts ──────────────────────────────────────────────────────────────

  async buildPayout(adminId: string, dto: BuildPayoutBatchDto) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);

    return this.prisma.$transaction(async (tx) => {
      const entries = await tx.commissionEntry.findMany({
        where: { id: { in: dto.commissionEntryIds } },
      });
      if (entries.length !== dto.commissionEntryIds.length) {
        throw new BadRequestException('One or more commission entries not found');
      }
      const referrerIds = new Set(entries.map((e) => e.referrerId));
      if (referrerIds.size !== 1) {
        throw new BadRequestException('Batch must target a single referrer');
      }
      const referrerId = [...referrerIds][0];
      const notApproved = entries.filter((e) => e.payoutStatus !== CommissionEntryStatus.APPROVED);
      if (notApproved.length > 0) {
        throw new BadRequestException(
          `Entries must all be APPROVED. ${notApproved.length} are not.`,
        );
      }
      const totalAmount = entries.reduce(
        (acc, e) => acc.plus(e.commissionEarned),
        new Prisma.Decimal(0),
      );
      const payout = await tx.commissionPayout.create({
        data: {
          referrerId,
          amount: totalAmount,
          status: 'PENDING',
          initiatedById: adminId,
          notes: dto.notes,
          entries: {
            create: entries.map((e) => ({
              commissionEntryId: e.id,
              amountIncluded: e.commissionEarned,
            })),
          },
        },
      });
      await this.audit.log({
        isActorAdmin: true,
        actionType: 'CREATE',
        entityType: 'CommissionPayout',
        entityId: payout.id,
        eventCategory: 'commission',
        changedById: adminId,
        message: `Built payout batch of ${entries.length} entries, ₹${totalAmount.toFixed(2)}`,
      });
      return payout;
    });
  }

  async listPayouts() {
    return this.prisma.commissionPayout.findMany({
      orderBy: { initiatedAt: 'desc' },
      include: {
        referrer: { select: { id: true, firstName: true, lastName: true, email: true } },
        entries: { select: { commissionEntryId: true, amountIncluded: true } },
      },
    });
  }

  async markPayoutPaid(adminId: string, payoutId: string, dto: MarkPayoutPaidDto) {
    const roles = await this.finalizedAdminRoles(adminId);
    requireFinance(adminId, roles);

    const paid = await this.prisma.$transaction(async (tx) => {
      const payout = await tx.commissionPayout.findUnique({
        where: { id: payoutId },
        include: { entries: true },
      });
      if (!payout) throw new NotFoundException('Payout not found');
      if (payout.status === 'PAID') {
        throw new BadRequestException('Payout already marked PAID');
      }
      const updated = await tx.commissionPayout.update({
        where: { id: payoutId },
        data: {
          status: 'PAID',
          paidAt: new Date(),
          externalRef: dto.externalRef,
          notes: dto.notes ?? payout.notes,
        },
      });
      await tx.commissionEntry.updateMany({
        where: { id: { in: payout.entries.map((e) => e.commissionEntryId) } },
        data: { payoutStatus: 'PAID' },
      });
      await this.audit.log({
        isActorAdmin: true,
        actionType: 'COMMISSION_PAID',
        entityType: 'CommissionPayout',
        entityId: payoutId,
        eventCategory: 'commission',
        changedById: adminId,
        message: dto.externalRef,
      });
      return updated;
    });
    await this.notifications
      ?.publish({
        eventType: 'COMMISSION_PAID',
        userId: paid.referrerId,
        referenceId: paid.id,
        dedupeKey: `commission-paid:${paid.id}`,
        variables: { amount: new Prisma.Decimal(paid.amount).toFixed(2) },
      })
      .catch(() => undefined);
    return paid;
  }

  // ─── Reports ──────────────────────────────────────────────────────────────

  async report(from?: string, to?: string) {
    const where: Prisma.CommissionEntryWhereInput = {};
    if (from) where.transactionDate = { ...(where.transactionDate as object), gte: new Date(from) };
    if (to) where.transactionDate = { ...(where.transactionDate as object), lte: new Date(to) };
    const grouped = await this.prisma.commissionEntry.groupBy({
      by: ['referrerId', 'payoutStatus'],
      where,
      _sum: { commissionEarned: true },
      _count: true,
    });
    return grouped.map((row) => ({
      referrerId: row.referrerId,
      status: row.payoutStatus,
      count: row._count,
      total: row._sum.commissionEarned?.toFixed(2) ?? '0.00',
    }));
  }
}
