import {
  Optional,
  BadRequestException,
  ConflictException,
  NotFoundException,
  Injectable,
} from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import * as crypto from 'crypto';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CONSENT_VERSION } from './dto/referral.dto';
import {
  BLOCKED_REFEREE_STATUSES,
  DEFAULT_REWARD_SUCCESS_CONDITIONS,
  customerFundsLimit,
  FUNDS_RULE_SETTING_KEY,
  FUNDS_SUCCESS_CONDITIONS,
  FUNDS_TIERS_SETTING_KEY,
  loadFundsRule,
  loadReferralTiers,
  parseFundsRule,
  parseReferralTiers,
  refereeSuccessWhere,
  type ReferralSuccessConditions,
} from './referral-tiers';
import type { AdminReferralQueryDto, ReferralListQueryDto, SubmitReferralDto, UpdateReferralStatusDto } from './dto/referral.dto';

export const MAX_REFERRALS_PER_USER = 50;
const VALIDATE_WINDOW_MS = 60_000;
const VALIDATE_MAX_PER_IP = 20;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const PUBLIC_USER = {
  id: true,
  firstName: true,
  lastName: true,
} as const;


export type ReferralRewardState = 'PENDING' | 'APPROVED' | 'CREDITED' | 'INVALID';

export type ReferralMilestone = { referrals: number; reward: number };

const MILESTONES_SETTING_KEY = 'referral.milestones';
const REWARD_PER_REFERRAL_KEY = 'referral.reward_per_referral';
const SUCCESS_CONDITIONS_KEY = 'referral.success_conditions';

/** Validates admin reward conditions; null when unusable. */
export function parseSuccessConditions(value: unknown): ReferralSuccessConditions | null {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const keys: Array<keyof ReferralSuccessConditions> = ['kycApproved', 'fundsDisbursed', 'firstEmiPaid'];
  if (!keys.every((key) => typeof row[key] === 'boolean')) return null;
  return { kycApproved: row.kycApproved as boolean, fundsDisbursed: row.fundsDisbursed as boolean, firstEmiPaid: row.firstEmiPaid as boolean };
}

function parseRewardAmount(value: unknown): number | null {
  const raw = typeof value === 'string' ? Number(value) : value;
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 && Math.round(raw * 100) === raw * 100 ? raw : null;
}

export const DEFAULT_REFERRAL_MILESTONES: ReferralMilestone[] = [
  { referrals: 1, reward: 2000 },
  { referrals: 2, reward: 5000 },
  { referrals: 3, reward: 8000 },
];

/** Validates an admin-supplied milestone list; returns null when it is unusable. */
export function parseReferralMilestones(value: unknown): ReferralMilestone[] | null {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const rows: ReferralMilestone[] = [];
  for (const item of raw) {
    const row = item as Partial<ReferralMilestone>;
    if (
      !Number.isInteger(row.referrals) ||
      (row.referrals as number) < 1 ||
      typeof row.reward !== 'number' ||
      !Number.isFinite(row.reward) ||
      row.reward <= 0
    ) {
      return null;
    }
    rows.push({ referrals: row.referrals as number, reward: row.reward });
  }
  if (new Set(rows.map((row) => row.referrals)).size !== rows.length) return null;
  return rows.sort((a, b) => a.referrals - b.referrals);
}

export type ReferralStage = 'REGISTERED' | 'KYC_COMPLETED' | 'SUCCESSFUL' | 'INACTIVE';

/** Customer-facing progress. SUCCESSFUL matches the funds-limit rule (approved KYC, account not blocked). */
export function referralStage(
  referee: { status: UserStatus; kycApplications: Array<{ status: string }> } | null,
): ReferralStage {
  if (!referee || BLOCKED_REFEREE_STATUSES.includes(referee.status)) return 'INACTIVE';
  const statuses = referee.kycApplications.map((row) => row.status);
  if (FUNDS_SUCCESS_CONDITIONS.kycApproved && statuses.includes('APPROVED')) return 'SUCCESSFUL';
  return statuses.some((status) => ['SUBMITTED', 'UNDER_REVIEW'].includes(status)) ? 'KYC_COMPLETED' : 'REGISTERED';
}

@Injectable()
export class ReferralsService {
  private readonly validateHits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  /**
   * Called after anything that can complete a referral (KYC approval, disbursement, EMI paid).
   * Alerts staff and the referrer once per referral; dedupe keys make repeats harmless.
   */
  async checkRefereeProgress(refereeId: string) {
    if (!this.notifications) return;
    try {
      const referral = await this.prisma.referral.findUnique({
        where: { refereeId },
        select: { id: true, referrerId: true, paidAt: true, referee: { select: { firstName: true, lastName: true } } },
      });
      if (!referral || referral.paidAt) return;
      const eligibility = await this.getReferralRewardEligibility(referral.id);
      if (!eligibility.eligible) return;
      const name = [referral.referee?.firstName, referral.referee?.lastName].filter(Boolean).join(' ') || 'Your friend';
      await this.notifications.notifyStaff({
        event: 'REFERRAL_ELIGIBLE',
        title: 'Referral ready to credit',
        body: `${name}'s referral meets the reward conditions.`,
        link: '/admin/referrals',
        referenceId: referral.id,
        dedupeKey: `referral-eligible:${referral.id}`,
      });
      await this.notifications.publish({
        eventType: 'REFERRAL_SUCCESSFUL',
        userId: referral.referrerId,
        referenceId: referral.id,
        dedupeKey: `referral-successful:${referral.id}`,
        variables: { name: referral.referee?.firstName || 'Your friend' },
      });
    } catch {
      // Notifications are best-effort and must not fail the payment/KYC flow that called this.
    }
  }

  /**
   * Wallet view built from existing ledgers. Only money that is credited (referral rewards,
   * approved membership rewards) or approved (commission) counts as available; anything still
   * accruing or awaiting admin credit is shown as pending. Money already paid to the bank is excluded.
   */
  async getWallet(userId: string) {
    const [referrals, commission, payouts, memberRewards, kyc, rewardPerReferral, states] = await Promise.all([
      this.prisma.referral.findMany({
        where: { referrerId: userId, refereeId: { not: null }, paidAt: { not: null } },
        select: { id: true, rewardAmount: true, paidAt: true, referee: { select: { firstName: true } } },
        orderBy: { paidAt: 'desc' },
      }),
      this.prisma.commissionEntry.findMany({
        where: { referrerId: userId },
        select: { id: true, commissionEarned: true, payoutStatus: true, transactionDate: true },
        orderBy: { transactionDate: 'desc' },
        take: 200,
      }),
      this.prisma.commissionPayout.findMany({
        where: { referrerId: userId },
        select: { id: true, amount: true, status: true, initiatedAt: true, paidAt: true },
        orderBy: { initiatedAt: 'desc' },
      }),
      this.prisma.membershipReward.findMany({
        where: { referrerId: userId },
        select: { id: true, rewardAmount: true, status: true, createdAt: true, approvedAt: true, paidAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.kycApplication.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          status: true,
          details: {
            select: { accountHolderName: true, bankName: true, accountLastFour: true, ifsc: true, accountType: true, bankVerifiedAt: true },
          },
        },
      }),
      this.loadRewardPerReferral(),
      this.signupRewardStates(userId),
    ]);
    const zero = new Prisma.Decimal(0);
    const sum = <T>(rows: T[], pick: (row: T) => Prisma.Decimal | null | undefined) =>
      rows.reduce((total, row) => total.add(pick(row) ?? zero), zero);

    const referralCredited = sum(referrals, (row) => row.rewardAmount);
    const commissionAvailable = sum(commission.filter((row) => row.payoutStatus === 'APPROVED'), (row) => row.commissionEarned);
    const commissionPending = sum(
      commission.filter((row) => row.payoutStatus === 'ACCRUED' || row.payoutStatus === 'ON_HOLD'),
      (row) => row.commissionEarned,
    );
    const membershipAvailable = sum(memberRewards.filter((row) => row.status === 'APPROVED'), (row) => row.rewardAmount);
    const membershipPending = sum(
      memberRewards.filter((row) => row.status === 'PENDING' || row.status === 'ON_HOLD'),
      (row) => row.rewardAmount,
    );
    const paidOut = sum(payouts.filter((row) => row.status === 'PAID'), (row) => row.amount).add(
      sum(memberRewards.filter((row) => row.status === 'PAID'), (row) => row.rewardAmount),
    );
    const awaitingCredit = states.filter((row) => row.state === 'APPROVED').length;
    const awaitingCreditEstimate = rewardPerReferral ? new Prisma.Decimal(rewardPerReferral).mul(awaitingCredit) : null;

    type Tx = { id: string; type: string; label: string; amount: string; status: string; date: Date | null; direction: 'IN' | 'OUT' };
    const transactions: Tx[] = [
      ...referrals.map((row) => ({
        id: `referral:${row.id}`,
        type: 'REFERRAL_REWARD',
        label: `Referral reward${row.referee?.firstName ? ` · ${row.referee.firstName}` : ''}`,
        amount: (row.rewardAmount ?? zero).toFixed(2),
        status: 'CREDITED',
        date: row.paidAt,
        direction: 'IN' as const,
      })),
      ...commission.map((row) => ({
        id: `commission:${row.id}`,
        type: 'COMMISSION',
        label: 'Commission on referred repayment',
        amount: row.commissionEarned.toFixed(2),
        status: row.payoutStatus,
        date: row.transactionDate,
        direction: 'IN' as const,
      })),
      ...memberRewards.map((row) => ({
        id: `membership:${row.id}`,
        type: 'MEMBERSHIP_REWARD',
        label: 'Membership referral reward',
        amount: row.rewardAmount.toFixed(2),
        status: row.status,
        date: row.paidAt ?? row.approvedAt ?? row.createdAt,
        direction: 'IN' as const,
      })),
      ...payouts.map((row) => ({
        id: `payout:${row.id}`,
        type: 'PAYOUT',
        label: 'Paid to your bank account',
        amount: row.amount.toFixed(2),
        status: row.status,
        date: row.paidAt ?? row.initiatedAt,
        direction: 'OUT' as const,
      })),
    ].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));

    return {
      availableBalance: referralCredited.add(commissionAvailable).add(membershipAvailable).toFixed(2),
      pendingBalance: commissionPending.add(membershipPending).toFixed(2),
      paidOut: paidOut.toFixed(2),
      referralRewards: {
        creditedTotal: referralCredited.toFixed(2),
        creditedCount: referrals.length,
        awaitingCreditCount: awaitingCredit,
        awaitingCreditEstimate: awaitingCreditEstimate?.toFixed(2) ?? null,
      },
      commission: { approved: commissionAvailable.toFixed(2), pending: commissionPending.toFixed(2) },
      bank: kyc?.details?.accountLastFour
        ? {
            accountHolderName: kyc.details.accountHolderName,
            bankName: kyc.details.bankName,
            accountLastFour: kyc.details.accountLastFour.slice(-4),
            ifsc: kyc.details.ifsc,
            accountType: kyc.details.accountType,
            verified: Boolean(kyc.details.bankVerifiedAt),
            verificationStatus: kyc.details.bankVerifiedAt ? 'VERIFIED' : 'NOT_VERIFIED',
            verifiedAt: kyc.details.bankVerifiedAt,
          }
        : null,
      // Withdrawals are paid by RupayAid staff as commission payouts; there is no self-service withdrawal.
      withdrawal: { selfService: false },
      transactions: transactions.map((row) => ({ ...row, date: row.date?.toISOString() ?? null })),
    };
  }

  private async notifyNewReferral(title: string, body: string, referenceId: string) {
    await this.notifications?.notifyStaff({
      event: 'REFERRAL_NEW',
      title,
      body,
      link: '/admin/referrals',
      referenceId,
      dedupeKey: `referral-new:${referenceId}`,
    });
  }

  normalizeCode(raw: string): string {
    return raw.trim().toUpperCase();
  }

  private async loadMilestones(): Promise<ReferralMilestone[]> {
    const setting = await this.prisma.systemSetting
      .findUnique({ where: { key: MILESTONES_SETTING_KEY } })
      .catch(() => null);
    return (setting && parseReferralMilestones(setting.value)) || DEFAULT_REFERRAL_MILESTONES;
  }

  private async readSetting(key: string) {
    const setting = await this.prisma.systemSetting.findUnique({ where: { key } }).catch(() => null);
    return setting?.value;
  }

  /** Conditions for a referral to earn a reward. Defaults to the funds rule until an admin changes it. */
  async loadSuccessConditions(): Promise<ReferralSuccessConditions> {
    return parseSuccessConditions(await this.readSetting(SUCCESS_CONDITIONS_KEY)) || DEFAULT_REWARD_SUCCESS_CONDITIONS;
  }

  /** Suggested reward per successful referral; null means the admin enters it when crediting. */
  async loadRewardPerReferral(): Promise<number | null> {
    return parseRewardAmount(await this.readSetting(REWARD_PER_REFERRAL_KEY));
  }

  async getSettings() {
    const [milestones, fundsTiers, fundsRule, rewardPerReferral, successConditions] = await Promise.all([
      this.loadMilestones(),
      loadReferralTiers(this.prisma),
      loadFundsRule(this.prisma),
      this.loadRewardPerReferral(),
      this.loadSuccessConditions(),
    ]);
    return { milestones, fundsTiers, fundsRule, rewardPerReferral, successConditions };
  }

  /** Admin edit of reward milestones and funds tiers. The previous values go to the audit log. */
  async updateSettings(
    input: { milestones?: unknown[]; fundsTiers?: unknown[]; fundsRule?: unknown; rewardPerReferral?: unknown; successConditions?: unknown },
    adminUserId: string,
  ) {
    const milestones = input.milestones === undefined ? undefined : parseReferralMilestones(input.milestones);
    if (input.milestones !== undefined && !milestones) {
      throw new BadRequestException(
        'Milestones need whole-number referral counts (1 or more, no repeats) and a positive reward.',
      );
    }
    const fundsTiers = input.fundsTiers === undefined ? undefined : parseReferralTiers(input.fundsTiers);
    if (input.fundsTiers !== undefined && (!fundsTiers || new Set(fundsTiers.map((t) => t.minReferrals)).size !== fundsTiers.length)) {
      throw new BadRequestException(
        'Funds tiers need a label, a positive maximum amount and unique referral counts, starting at 0.',
      );
    }
    const fundsRule = input.fundsRule === undefined ? undefined : parseFundsRule(input.fundsRule);
    if (input.fundsRule !== undefined && !fundsRule) {
      throw new BadRequestException('Enter whole rupee amounts for the starting limit (above 0) and the increase per referral.');
    }
    const rewardPerReferral =
      input.rewardPerReferral === undefined ? undefined : input.rewardPerReferral === null ? null : parseRewardAmount(input.rewardPerReferral);
    if (input.rewardPerReferral !== undefined && input.rewardPerReferral !== null && rewardPerReferral === null) {
      throw new BadRequestException('Reward per referral must be a positive rupee amount (up to 2 decimals), or empty.');
    }
    const successConditions =
      input.successConditions === undefined ? undefined : parseSuccessConditions(input.successConditions);
    if (input.successConditions !== undefined && !successConditions) {
      throw new BadRequestException('Success conditions must say yes or no for KYC, funds sent and first EMI paid.');
    }
    if (!milestones && !fundsTiers && !fundsRule && rewardPerReferral === undefined && !successConditions) {
      throw new BadRequestException('Nothing to update.');
    }
    const before = await this.getSettings();
    await this.prisma.$transaction(async (tx) => {
      const writes: Array<[string, unknown, string]> = [];
      if (milestones) writes.push([MILESTONES_SETTING_KEY, milestones, 'Referral reward milestones (count → ₹ reward)']);
      if (fundsTiers) writes.push([FUNDS_TIERS_SETTING_KEY, fundsTiers, 'Funds request cap by successful referral count']);
      if (fundsRule) writes.push([FUNDS_RULE_SETTING_KEY, fundsRule, 'Funds limit for customers who joined with a code']);
      if (rewardPerReferral !== undefined) writes.push([REWARD_PER_REFERRAL_KEY, rewardPerReferral, 'Suggested reward per successful referral (₹)']);
      if (successConditions) writes.push([SUCCESS_CONDITIONS_KEY, successConditions, 'Conditions for a referral to earn a reward']);
      for (const [key, value, description] of writes) {
        await tx.systemSetting.upsert({
          where: { key },
          create: { key, value: (value ?? Prisma.JsonNull) as Prisma.InputJsonValue, type: 'json', description, updatedById: adminUserId },
          update: { value: (value ?? Prisma.JsonNull) as Prisma.InputJsonValue, type: 'json', updatedById: adminUserId },
        });
      }
      await tx.auditLog.create({
        data: {
          actionType: 'SETTING_CHANGED',
          entityType: 'SystemSetting',
          entityId: writes.map(([key]) => key).join(','),
          eventCategory: 'REFERRAL',
          actorIsAdminBoolean: true,
          changedById: adminUserId,
          message: 'Referral settings updated by admin',
          diffSummary: {
            ...(milestones ? { milestones: { from: before.milestones, to: milestones } } : {}),
            ...(fundsTiers ? { fundsTiers: { from: before.fundsTiers, to: fundsTiers } } : {}),
            ...(fundsRule ? { fundsRule: { from: before.fundsRule, to: fundsRule } } : {}),
            ...(rewardPerReferral !== undefined ? { rewardPerReferral: { from: before.rewardPerReferral, to: rewardPerReferral } } : {}),
            ...(successConditions ? { successConditions: { from: before.successConditions, to: successConditions } } : {}),
          } as Prisma.InputJsonValue,
        },
      });
    });
    return this.getSettings();
  }

  async getMilestones(userId?: string) {
    const [milestones, rewardPerReferral, successConditions] = await Promise.all([
      this.loadMilestones(),
      this.loadRewardPerReferral(),
      this.loadSuccessConditions(),
    ]);
    let convertedCount = 0;
    let earned = new Prisma.Decimal(0);
    if (userId) {
      const states = await this.signupRewardStates(userId);
      convertedCount = states.filter((row) => row.state === 'CREDITED' || row.state === 'APPROVED').length;
      earned = states.reduce(
        (sum, row) => (row.rewardAmount ? sum.add(row.rewardAmount) : sum),
        new Prisma.Decimal(0),
      );
    }
    return {
      convertedCount,
      earnedRewards: earned.toFixed(2),
      rewardPerReferral,
      successConditions,
      milestones: milestones.map((m) => ({
        referrals: m.referrals,
        reward: m.reward,
        achieved: convertedCount >= m.referrals,
      })),
    };
  }

  /** Reward state of every code signup made by this referrer. */
  private async signupRewardStates(referrerId: string) {
    const conditions = await this.loadSuccessConditions();
    const [rows, eligible] = await Promise.all([
      this.prisma.referral.findMany({
        where: { referrerId, refereeId: { not: null } },
        select: { id: true, paidAt: true, rewardAmount: true, referee: { select: { status: true } } },
      }),
      this.prisma.referral.findMany({
        where: { referrerId, refereeId: { not: null }, paidAt: null, referee: refereeSuccessWhere(conditions) },
        select: { id: true },
      }),
    ]);
    const eligibleIds = new Set(eligible.map((row) => row.id));
    return rows.map((row) => {
      const blocked = BLOCKED_REFEREE_STATUSES.includes(row.referee?.status as UserStatus);
      const state: ReferralRewardState =
        row.paidAt != null
          ? 'CREDITED'
          : blocked
            ? 'INVALID'
            : eligibleIds.has(row.id)
              ? 'APPROVED'
              : 'PENDING';
      return {
        id: row.id,
        state,
        rewardAmount: row.paidAt != null ? (row.rewardAmount?.toFixed(2) ?? null) : null,
      };
    });
  }

  async provisionForUser(userId: string, ip?: string, userAgent?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return null;
    }
    if (user.referralCode) {
      return user;
    }
    // Conditional write prevents two requests from replacing a code already shared.
    let allocated = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = await this.allocateUniqueCode();
      try {
        const result = await this.prisma.user.updateMany({
          where: { id: userId, referralCode: null },
          data: { referralCode: code, referralCodeCreatedAt: new Date() },
        });
        allocated = result.count === 1;
        break;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
        if (attempt === 7) throw error;
      }
    }
    const updated = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!allocated) return updated;
    await this.audit.log({
      actionType: 'REFERRAL_CODE_GENERATED',
      entityType: 'User',
      entityId: userId,
      eventCategory: 'REFERRAL',
      changedById: userId,
      changedForUserId: userId,
      message: 'Referral code generated',
      ipAddress: ip,
      userAgent,
    });
    return updated;
  }

  async validateCode(rawCode: string, ip: string, requesterId?: string) {
    this.assertValidateRate(ip);
    return this.checkCode(rawCode, requesterId);
  }

  /** Stops a signup that carries a code which would not create a referral. */
  async assertUsableCode(rawCode?: string) {
    if (!rawCode?.trim()) return;
    const result = await this.checkCode(rawCode);
    if (result.valid) return;
    throw new BadRequestException(
      result.reason === 'limit'
        ? 'This referral code has reached its limit. Ask for another code.'
        : 'This referral code is not valid. Check it, or remove it to continue without one.',
    );
  }

  private async checkCode(rawCode: string, requesterId?: string) {
    const code = this.normalizeCode(rawCode);
    if (!/^RAP-[A-Z0-9]{8}$/.test(code)) {
      return { valid: false, reason: 'invalid_format' as const };
    }
    const owner = await this.prisma.user.findUnique({
      where: { referralCode: code },
      select: { id: true, status: true },
    });
    if (!owner || ['DELETED', 'BANNED', 'SUSPENDED'].includes(owner.status)) {
      return { valid: false, reason: 'not_found' as const };
    }
    if (requesterId && owner.id === requesterId) {
      return { valid: false, reason: 'self' as const };
    }
    const outbound = await this.prisma.referral.count({ where: { referrerId: owner.id, refereeId: { not: null } } });
    if (outbound >= MAX_REFERRALS_PER_USER) {
      return { valid: false, reason: 'limit' as const };
    }
    return { valid: true as const };
  }

  async applyAtFirstVerification(input: {
    refereeId: string;
    rawCode?: string;
    firstVerification: boolean;
    ip?: string;
    userAgent?: string;
  }) {
    const code = input.rawCode ? this.normalizeCode(input.rawCode) : '';
    if (!code) {
      return null;
    }
    if (!input.firstVerification) {
      await this.reject(input.refereeId, code, 'existing_account', input.ip, input.userAgent);
      return null;
    }

    const owner = await this.prisma.user.findUnique({ where: { referralCode: code } });
    if (!owner) {
      await this.reject(input.refereeId, code, 'not_found', input.ip, input.userAgent);
      return null;
    }
    if (owner.id === input.refereeId) {
      await this.reject(input.refereeId, code, 'self', input.ip, input.userAgent);
      return null;
    }

    const alreadyReferred = await this.prisma.referral.findUnique({
      where: { refereeId: input.refereeId },
    });
    if (alreadyReferred) {
      await this.reject(input.refereeId, code, 'duplicate', input.ip, input.userAgent);
      return null;
    }

    const outbound = await this.prisma.referral.count({ where: { referrerId: owner.id, refereeId: { not: null } } });
    if (outbound >= MAX_REFERRALS_PER_USER) {
      await this.reject(input.refereeId, code, 'limit', input.ip, input.userAgent);
      return null;
    }

    try {
      const created = await this.prisma.referral.create({
        data: {
          referrerId: owner.id,
          refereeId: input.refereeId,
          code,
          status: 'ACCEPTED',
          metadata: { appliedAt: new Date().toISOString() },
        },
      });
      await this.audit.log({
        actionType: 'REFERRAL_CREATED',
        entityType: 'Referral',
        entityId: created.id,
        eventCategory: 'REFERRAL',
        changedById: input.refereeId,
        changedForUserId: owner.id,
        message: 'Referral relationship created',
        ipAddress: input.ip,
        userAgent: input.userAgent,
      });
      await this.notifyNewReferral('New referral signup', 'A customer signed up with a referral code.', created.id);
      const referee = await this.prisma.user.findUnique({ where: { id: input.refereeId }, select: { firstName: true } });
      await this.notifications
        ?.publish({
          eventType: 'REFERRAL_REGISTERED',
          userId: owner.id,
          referenceId: created.id,
          dedupeKey: `referral-registered:${created.id}`,
          variables: { name: referee?.firstName || 'Your friend' },
        })
        .catch(() => undefined);
      return created;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        await this.reject(input.refereeId, code, 'duplicate', input.ip, input.userAgent);
        return null;
      }
      throw error;
    }
  }

  async getMine(userId: string) {
    await this.provisionForUser(userId);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        referralCode: true,
        referralCodeCreatedAt: true,
        createdAt: true,
      },
    });
    const [inbound, outbound, rewardStates] = await Promise.all([
      this.prisma.referral.findUnique({
        where: { refereeId: userId },
        include: { referrer: { select: PUBLIC_USER } },
      }),
      this.prisma.referral.findMany({
        where: { referrerId: userId, refereeId: { not: null } },
        include: {
          referee: {
            select: {
              ...PUBLIC_USER,
              phoneNumber: true,
              status: true,
              kycApplications: { select: { status: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.signupRewardStates(userId),
    ]);
    const limit = await customerFundsLimit(this.prisma, userId);
    const stages = outbound.map((row) => referralStage(row.referee));
    const successful = stages.filter((stage) => stage === 'SUCCESSFUL').length;
    const inactive = stages.filter((stage) => stage === 'INACTIVE').length;
    const stateById = new Map(rewardStates.map((row) => [row.id, row]));

    return {
      code: user?.referralCode || null,
      codeCreatedAt: user?.referralCodeCreatedAt || user?.createdAt || null,
      invitePath: user?.referralCode ? `/login?ref=${user.referralCode}` : null,
      referredBy: inbound
        ? {
            firstName: inbound.referrer.firstName,
            lastName: inbound.referrer.lastName,
            acceptedAt: inbound.createdAt,
            status: inbound.status,
          }
        : null,
      referredCount: outbound.length,
      progress: {
        total: outbound.length,
        successful,
        pending: outbound.length - successful - inactive,
        inactive,
        limitBasis: limit.basis,
        currentLimit: limit.maxAmount,
        unlockedAmount:
          limit.basis === 'REFERRAL_CODE' ? limit.maxAmount - limit.rule.baseAmount : limit.maxAmount,
        nextLimit: limit.next,
      },
      referred: outbound.map((row, index) => ({
        id: row.id,
        firstName: row.referee?.firstName || '',
        lastName: row.referee?.lastName || '',
        mobile: row.referee?.phoneNumber || null,
        stage: stages[index],
        createdAt: row.createdAt,
        status: row.status,
        rewardState: stateById.get(row.id)?.state ?? 'PENDING',
        rewardAmount: stateById.get(row.id)?.rewardAmount ?? null,
      })),
    };
  }

  async submit(userId: string, dto: SubmitReferralDto) {
    const user = await this.provisionForUser(userId);
    if (!user?.referralCode) throw new NotFoundException('Customer not found');
    try {
      const row = await this.prisma.referral.create({
        data: {
          referrerId: userId, code: user.referralCode,
          referredName: dto.referredName, referredPhone: dto.referredPhone,
          status: 'PENDING', consentAttestedAt: new Date(), consentVersion: CONSENT_VERSION,
        },
        select: { id: true, referredName: true, referredPhone: true, status: true, createdAt: true },
      });
      // No name or phone in the staff alert body; staff open the referral list to see contact details.
      await this.notifyNewReferral('New referral submitted', 'A customer submitted a friend for contact.', row.id);
      return row;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        // Do not disclose who submitted the number or their referral status.
        throw new ConflictException('A referral for this mobile number has already been submitted.');
      }
      throw error;
    }
  }

  async listMine(userId: string, query: ReferralListQueryDto) {
    return this.list({ referrerId: userId, referredPhone: { not: null } }, query, false);
  }

  async statistics(userId: string) {
    const [counts, states] = await Promise.all([
      this.prisma.referral.groupBy({
        by: ['status'], where: { referrerId: userId, referredPhone: { not: null } }, _count: { _all: true },
      }),
      this.signupRewardStates(userId),
    ]);
    const count = (status: string) => counts.find((row) => row.status === status)?._count._all ?? 0;
    const contactTotal = counts.reduce((sum, row) => sum + row._count._all, 0);
    const byState = (state: ReferralRewardState) => states.filter((row) => row.state === state);
    const credited = byState('CREDITED');
    return {
      total: contactTotal,
      pending: count('PENDING'), contacted: count('CONTACTED'), converted: count('CONVERTED'), rejected: count('REJECTED'),
      signups: states.length,
      totalReferrals: contactTotal + states.length,
      successful: credited.length + byState('APPROVED').length,
      rewards: {
        earnedAmount: credited
          .reduce((sum, row) => (row.rewardAmount ? sum.add(row.rewardAmount) : sum), new Prisma.Decimal(0))
          .toFixed(2),
        earnedCount: credited.length,
        approvedCount: byState('APPROVED').length,
        pendingCount: byState('PENDING').length,
      },
    };
  }

  async listAdmin(query: AdminReferralQueryDto) {
    const search = query.search?.trim();
    return this.list({
      referredPhone: { not: null }, status: query.status,
      ...(search ? { OR: [
        { referredName: { contains: search, mode: 'insensitive' as const } },
        { referredPhone: { contains: search.replace(/[\s()-]/g, '') } },
      ] } : {}),
    }, query, true);
  }

  private async list(where: Prisma.ReferralWhereInput, query: ReferralListQueryDto, admin: boolean) {
    const { page = 1, limit = 20 } = query;
    const [data, total] = await this.prisma.$transaction([
      this.prisma.referral.findMany({ where, skip: (page - 1) * limit, take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, referredName: true, referredPhone: true, status: true,
          createdAt: true, updatedAt: true, consentAttestedAt: true, consentVersion: true,
          ...(admin ? { referrer: { select: { ...PUBLIC_USER, email: true } }, code: true } : {}),
        },
      }),
      this.prisma.referral.count({ where }),
    ]);
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  /**
   * A referral is eligible for a reward once the referee meets every condition the
   * admin enabled (referral.success_conditions). Enforced server-side from the
   * referee's own records so the admin UI cannot bypass it with a crafted body.
   */
  async getReferralRewardEligibility(referralId: string) {
    const referral = await this.prisma.referral.findUnique({
      where: { id: referralId },
      include: {
        referrer: { select: { id: true, firstName: true, lastName: true, email: true } },
        referee: { select: { id: true, firstName: true, lastName: true, email: true, status: true } },
      },
    });
    if (!referral) {
      throw new NotFoundException('Referral not found');
    }
    if (!referral.refereeId) {
      return this.ineligible(referral, 'This referral is not linked to a signed-up customer yet.');
    }
    if (referral.paidAt == null && referral.referee && BLOCKED_REFEREE_STATUSES.includes(referral.referee.status)) {
      return this.ineligible(referral, 'The referred customer account is suspended, banned or deleted.');
    }

    const [kyc, disbursement, paidInstallment] = await Promise.all([
      this.prisma.kycApplication.findFirst({
        where: { userId: referral.refereeId, status: 'APPROVED' },
        select: { id: true, reviewedAt: true, createdAt: true },
      }),
      this.prisma.loanDisbursement.findFirst({
        where: { loanApplication: { userId: referral.refereeId }, status: 'SUCCESS' },
        orderBy: { successAt: 'asc' },
        select: { id: true, successAt: true, loanApplicationId: true },
      }),
      this.prisma.repaymentSchedule.findFirst({
        where: {
          loanApplication: { userId: referral.refereeId },
          status: 'PAID',
        },
        orderBy: { sequence: 'asc' },
        select: { id: true, sequence: true, loanApplicationId: true, paidAmount: true },
      }),
    ]);

    const checks = {
      kycApproved: Boolean(kyc),
      hasDisbursement: Boolean(disbursement),
      hasFirstEmiPaid: Boolean(paidInstallment),
    };
    const conditions = await this.loadSuccessConditions();
    const eligible =
      (!conditions.kycApproved || checks.kycApproved) &&
      (!conditions.fundsDisbursed || checks.hasDisbursement) &&
      (!conditions.firstEmiPaid || checks.hasFirstEmiPaid);
    const alreadyCredited =
      referral.status === 'CONVERTED' || referral.paidAt != null || referral.rewardAmount != null;

    return {
      referralId: referral.id,
      referrerId: referral.referrerId,
      refereeId: referral.refereeId,
      status: referral.status,
      alreadyCredited,
      eligible: eligible && !alreadyCredited,
      checks,
      reason: alreadyCredited
        ? 'This referral has already been credited.'
        : eligible
          ? null
          : this.missingReason(checks, conditions),
      referrer: referral.referrer,
      referee: referral.referee,
    };
  }

  private missingReason(
    checks: { kycApproved: boolean; hasDisbursement: boolean; hasFirstEmiPaid: boolean },
    conditions: ReferralSuccessConditions,
  ) {
    const missing: string[] = [];
    if (conditions.kycApproved && !checks.kycApproved) missing.push('referee KYC not approved');
    if (conditions.fundsDisbursed && !checks.hasDisbursement) missing.push('no successful funds disbursement');
    if (conditions.firstEmiPaid && !checks.hasFirstEmiPaid) missing.push('first repayment not paid');
    return `Cannot credit yet: ${missing.join(', ')}.`;
  }

  private ineligible(
    referral: { id: string; referrerId: string; refereeId: string | null; status: string },
    reason: string,
  ) {
    return {
      referralId: referral.id,
      referrerId: referral.referrerId,
      refereeId: referral.refereeId,
      status: referral.status,
      alreadyCredited: false,
      eligible: false,
      checks: { kycApproved: false, hasDisbursement: false, hasFirstEmiPaid: false },
      reason,
      referrer: null,
      referee: null,
    };
  }

  /**
   * Returns referrals whose referees have satisfied the three success
   * conditions (KYC approved + successful disbursement + first repayment paid)
   * but have not yet been credited. Used by the admin dashboard to surface a
   * work queue.
   */
  async listEligibleForCredit(limit = 20) {
    const take = Math.min(Math.max(1, Math.floor(limit)), 100);
    const conditions = await this.loadSuccessConditions();
    const rows = await this.prisma.referral.findMany({
      where: {
        status: { not: 'CONVERTED' },
        paidAt: null,
        refereeId: { not: null },
        referee: refereeSuccessWhere(conditions),
      },
      orderBy: { createdAt: 'asc' },
      take,
      include: {
        referrer: { select: { id: true, firstName: true, lastName: true, email: true } },
        referee: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });
    return rows.map((row) => ({
      referralId: row.id,
      code: row.code,
      status: row.status,
      createdAt: row.createdAt,
      referrer: row.referrer,
      referee: row.referee,
    }));
  }

  /**
   * Admin manual credit. Enforces the three success conditions server-side,
   * is idempotent (a second call on an already-credited referral is rejected),
   * and records the award on the Referral row + an append-only audit entry.
   */
  async creditReferralManually(
    referralId: string,
    input: { rewardAmount: number; note?: string },
    adminUserId: string,
  ) {
    if (!Number.isFinite(input.rewardAmount) || input.rewardAmount <= 0) {
      throw new BadRequestException('Reward amount must be a positive number');
    }
    const eligibility = await this.getReferralRewardEligibility(referralId);
    if (eligibility.alreadyCredited) {
      throw new ConflictException('This referral has already been credited.');
    }
    if (!eligibility.eligible) {
      throw new BadRequestException(eligibility.reason || 'Referral is not eligible for a reward yet.');
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      // Guarded write: only credit when still uncredited. Blocks concurrent double-credits.
      const result = await tx.referral.updateMany({
        where: { id: referralId, paidAt: null, status: { not: 'CONVERTED' } },
        data: {
          status: 'CONVERTED',
          rewardAmount: new Prisma.Decimal(String(input.rewardAmount)),
          paidAt: now,
        },
      });
      if (result.count !== 1) {
        throw new ConflictException('This referral has already been credited.');
      }
      await tx.auditLog.create({
        data: {
          actionType: 'REFERRAL_APPLIED',
          entityType: 'Referral',
          entityId: referralId,
          eventCategory: 'REFERRAL',
          actorIsAdminBoolean: true,
          changedById: adminUserId,
          changedForUserId: eligibility.referrerId,
          message: 'Referral reward manually credited by admin',
          metadata: {
            rewardAmount: new Prisma.Decimal(String(input.rewardAmount)).toFixed(2),
            note: input.note || null,
            checks: eligibility.checks,
          },
        },
      });
      return tx.referral.findUnique({ where: { id: referralId } });
    });

    await this.notifications
      ?.publish({
        eventType: 'REFERRAL_REWARD_CREDITED',
        userId: eligibility.referrerId,
        referenceId: referralId,
        dedupeKey: `referral-credited:${referralId}`,
        variables: {
          amount: new Prisma.Decimal(String(input.rewardAmount)).toFixed(2),
          name: eligibility.referee?.firstName || 'your friend',
        },
      })
      .catch(() => undefined);

    return {
      id: updated!.id,
      status: updated!.status,
      rewardAmount: updated!.rewardAmount?.toFixed(2) ?? null,
      paidAt: updated!.paidAt,
    };
  }

  async updateStatus(id: string, dto: UpdateReferralStatusDto, adminUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.referral.findFirst({ where: { id, referredPhone: { not: null } } });
      if (!row) throw new NotFoundException('Referral not found');
      const result = await tx.referral.updateMany({
        where: { id, updatedAt: row.updatedAt }, data: { status: dto.status },
      });
      if (!result.count) throw new ConflictException('Referral changed. Refresh and try again.');
      await tx.auditLog.create({ data: {
        actionType: 'REFERRAL_APPLIED', entityType: 'Referral', entityId: id,
        eventCategory: 'REFERRAL', actorIsAdminBoolean: true, changedById: adminUserId,
        message: 'Referral status updated', diffSummary: { from: row.status, to: dto.status },
      } });
      return { id, status: dto.status };
    });
  }

  private async allocateUniqueCode(): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = this.randomCode();
      const taken = await this.prisma.user.findUnique({
        where: { referralCode: code },
        select: { id: true },
      });
      if (!taken) {
        return code;
      }
    }
    throw new Error('Unable to allocate a unique referral code');
  }

  private randomCode(): string {
    const bytes = crypto.randomBytes(8);
    let body = '';
    for (let i = 0; i < 8; i += 1) {
      body += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return `RAP-${body}`;
  }

  private assertValidateRate(ip: string) {
    const now = Date.now();
    const current = this.validateHits.get(ip);
    if (!current || now > current.resetAt) {
      this.validateHits.set(ip, { count: 1, resetAt: now + VALIDATE_WINDOW_MS });
      return;
    }
    current.count += 1;
    if (current.count > VALIDATE_MAX_PER_IP) {
      throw new BadRequestException('Too many referral lookups. Try again shortly.');
    }
  }

  private async reject(
    userId: string,
    code: string,
    reason: string,
    ip?: string,
    userAgent?: string,
  ) {
    await this.audit.log({
      actionType: 'REFERRAL_REJECTED',
      entityType: 'Referral',
      entityId: userId,
      eventCategory: 'REFERRAL',
      changedById: userId,
      message: 'Referral application rejected',
      metadata: { reason, codePrefix: code.slice(0, 4) },
      ipAddress: ip,
      userAgent,
    });
  }
}
