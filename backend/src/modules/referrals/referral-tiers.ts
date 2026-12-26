import type { Prisma, UserStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

export const BLOCKED_REFEREE_STATUSES: UserStatus[] = ['DELETED', 'BANNED', 'SUSPENDED'];

export type ReferralSuccessConditions = {
  kycApproved: boolean;
  fundsDisbursed: boolean;
  firstEmiPaid: boolean;
};

/**
 * The funds-limit rule (owner decision 2026-12-23): a referral counts once the friend's KYC
 * is approved. It cannot require the friend to have received funds, because funds themselves
 * need a successful referral. Fixed on purpose: admins edit reward conditions separately
 * (referral.success_conditions), and that must never move anyone's funds limit.
 */
export const FUNDS_SUCCESS_CONDITIONS: ReferralSuccessConditions = {
  kycApproved: true,
  fundsDisbursed: false,
  firstEmiPaid: false,
};

/** Reward rule used until an admin saves referral.success_conditions. */
export const DEFAULT_REWARD_SUCCESS_CONDITIONS: ReferralSuccessConditions = {
  kycApproved: true,
  fundsDisbursed: true,
  firstEmiPaid: true,
};

/** Referee is not blocked and meets each enabled condition. */
export function refereeSuccessWhere(
  conditions: ReferralSuccessConditions = FUNDS_SUCCESS_CONDITIONS,
): Prisma.UserWhereInput {
  const loan: Prisma.LoanApplicationWhereInput = {
    ...(conditions.fundsDisbursed ? { disbursements: { some: { status: 'SUCCESS' } } } : {}),
    ...(conditions.firstEmiPaid ? { repaymentSchedule: { some: { status: 'PAID' } } } : {}),
  };
  return {
    status: { notIn: BLOCKED_REFEREE_STATUSES },
    ...(conditions.kycApproved ? { kycApplications: { some: { status: 'APPROVED' } } } : {}),
    ...(Object.keys(loan).length ? { loanApplications: { some: loan } } : {}),
  };
}

/** Successful referrals for the funds limit. Independent of reward credits and reward conditions. */
export function countSuccessfulReferrals(prisma: PrismaService, referrerId: string): Promise<number> {
  return prisma.referral.count({
    where: {
      referrerId,
      refereeId: { not: null },
      referee: refereeSuccessWhere(FUNDS_SUCCESS_CONDITIONS),
    },
  });
}

export type ReferralTier = {
  minReferrals: number;
  maxAmount: number;
  label: string;
  nextMilestone: { referralsNeeded: number; maxAmount: number } | null;
};

export type ReferralTierRow = { minReferrals: number; maxAmount: number; label: string };

export const FUNDS_TIERS_SETTING_KEY = 'referral.funds_tiers';

/** Owner-set defaults; admins change them in Referral settings (referral.funds_tiers). */
export const DEFAULT_REFERRAL_TIERS: ReferralTierRow[] = [
  { minReferrals: 0, maxAmount: 0, label: 'No successful referrals yet' },
  { minReferrals: 1, maxAmount: 10_000, label: '1 successful referral' },
  { minReferrals: 2, maxAmount: 15_000, label: '2 successful referrals' },
  { minReferrals: 3, maxAmount: 20_000, label: '3 successful referrals' },
];

/** Validates an admin-supplied tier table; returns null when it is unusable. */
export function parseReferralTiers(value: unknown): ReferralTierRow[] | null {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const rows: ReferralTierRow[] = [];
  for (const item of raw) {
    const row = item as Partial<ReferralTierRow>;
    if (
      !Number.isInteger(row.minReferrals) ||
      (row.minReferrals as number) < 0 ||
      typeof row.maxAmount !== 'number' ||
      !Number.isFinite(row.maxAmount) ||
      row.maxAmount < 0 ||
      typeof row.label !== 'string' ||
      !row.label.trim()
    ) {
      return null;
    }
    rows.push({ minReferrals: row.minReferrals as number, maxAmount: row.maxAmount, label: row.label.trim() });
  }
  rows.sort((a, b) => a.minReferrals - b.minReferrals);
  if (new Set(rows.map((row) => row.minReferrals)).size !== rows.length) return null;
  // Every customer must land in a tier, so the table has to start at zero referrals.
  if (rows[0].minReferrals !== 0) return null;
  return rows;
}

export async function loadReferralTiers(prisma: PrismaService): Promise<ReferralTierRow[]> {
  const setting = await prisma.systemSetting
    .findUnique({ where: { key: FUNDS_TIERS_SETTING_KEY } })
    .catch(() => null);
  return (setting && parseReferralTiers(setting.value)) || DEFAULT_REFERRAL_TIERS;
}

export function referralTierForCount(
  count: number,
  tiers: ReferralTierRow[] = DEFAULT_REFERRAL_TIERS,
): ReferralTier {
  const safe = Math.max(0, Math.floor(count));
  let current = tiers[0];
  for (const tier of tiers) {
    if (safe >= tier.minReferrals) current = tier;
  }
  const idx = tiers.indexOf(current);
  const next = tiers[idx + 1];
  return {
    minReferrals: current.minReferrals,
    maxAmount: current.maxAmount,
    label: current.label,
    nextMilestone: next
      ? { referralsNeeded: next.minReferrals - safe, maxAmount: next.maxAmount }
      : null,
  };
}

/** Funds rule for customers who joined with a referral code (owner decision 2026-12-24). */
export type ReferralFundsRule = { baseAmount: number; perReferralAmount: number };

export const FUNDS_RULE_SETTING_KEY = 'referral.funds_rule';
export const DEFAULT_FUNDS_RULE: ReferralFundsRule = { baseAmount: 10_000, perReferralAmount: 5_000 };

export function parseFundsRule(value: unknown): ReferralFundsRule | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { baseAmount, perReferralAmount } = value as Partial<ReferralFundsRule>;
  const valid = (amount: unknown): amount is number => Number.isInteger(amount) && (amount as number) >= 0;
  if (!valid(baseAmount) || !valid(perReferralAmount) || baseAmount === 0) return null;
  return { baseAmount, perReferralAmount };
}

export async function loadFundsRule(prisma: PrismaService): Promise<ReferralFundsRule> {
  const setting = await prisma.systemSetting
    .findUnique({ where: { key: FUNDS_RULE_SETTING_KEY } })
    .catch(() => null);
  return parseFundsRule(setting?.value) ?? DEFAULT_FUNDS_RULE;
}

export type CustomerFundsLimit = {
  /** EXISTING_ACCOUNT: joined without a code before the rule existed, so the older tiers still apply. */
  basis: 'REFERRAL_CODE' | 'EXISTING_ACCOUNT' | 'NO_REFERRAL_CODE';
  referralCount: number;
  maxAmount: number;
  label: string;
  next: { referralsNeeded: number; maxAmount: number } | null;
  tiers: ReferralTierRow[];
  rule: ReferralFundsRule;
};

export const NO_REFERRAL_CODE_MESSAGE =
  'Funds are available only to customers who registered with a valid referral code.';

const plural = (count: number) => (count === 1 ? '' : 's');

/** The one place a customer's funds limit is worked out. Apps, admin and loan checks all use it. */
export async function customerFundsLimit(prisma: PrismaService, userId: string): Promise<CustomerFundsLimit> {
  const [referralCount, joined, user, rule] = await Promise.all([
    countSuccessfulReferrals(prisma, userId),
    prisma.referral.findUnique({ where: { refereeId: userId }, select: { id: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { legacyFundsRule: true } }),
    loadFundsRule(prisma),
  ]);
  if (joined) {
    const amountFor = (count: number) => rule.baseAmount + rule.perReferralAmount * count;
    return {
      basis: 'REFERRAL_CODE',
      referralCount,
      maxAmount: amountFor(referralCount),
      label: referralCount ? `${referralCount} successful referral${plural(referralCount)}` : 'Joined with a referral code',
      next: rule.perReferralAmount > 0 ? { referralsNeeded: 1, maxAmount: amountFor(referralCount + 1) } : null,
      tiers: Array.from({ length: Math.max(4, referralCount + 2) }, (_, count) => ({
        minReferrals: count,
        maxAmount: amountFor(count),
        label: count ? `${count} successful referral${plural(count)}` : 'Joined with a referral code',
      })),
      rule,
    };
  }
  if (user?.legacyFundsRule) {
    const tiers = await loadReferralTiers(prisma);
    const tier = referralTierForCount(referralCount, tiers);
    return {
      basis: 'EXISTING_ACCOUNT',
      referralCount,
      maxAmount: tier.maxAmount,
      label: tier.label,
      next: tier.nextMilestone,
      tiers,
      rule,
    };
  }
  return {
    basis: 'NO_REFERRAL_CODE',
    referralCount,
    maxAmount: 0,
    label: 'No referral code',
    next: null,
    tiers: [],
    rule,
  };
}

/** Why the customer cannot request anything, or null when they have a limit. */
export function fundsLimitBlockReason(limit: CustomerFundsLimit): string | null {
  if (limit.maxAmount > 0) return null;
  if (limit.basis === 'NO_REFERRAL_CODE') return NO_REFERRAL_CODE_MESSAGE;
  return limit.next
    ? `Refer ${limit.next.referralsNeeded} friend${plural(limit.next.referralsNeeded)} to unlock funds up to ₹${limit.next.maxAmount.toLocaleString('en-IN')}. A referral counts once your friend's KYC is approved.`
    : 'Funds are not available for your account yet.';
}
