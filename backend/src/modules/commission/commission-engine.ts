import { Prisma } from '@prisma/client';
import {
  BPS_SCALE,
  Bps,
  CombineFormula,
  CommissionComputation,
  IncomeSlabFacts,
  PolicyFacts,
  ReferralSlabFacts,
} from './commission-types';

const dec = (v: Prisma.Decimal | string | number): Prisma.Decimal =>
  new Prisma.Decimal(typeof v === 'string' ? v : v.toString());

const ZERO = new Prisma.Decimal(0);

export function selectReferralSlab(
  qualifyingCount: number,
  slabs: ReferralSlabFacts[],
): ReferralSlabFacts | null {
  const active = slabs.filter((s) => s.isActive);
  for (const slab of active) {
    const inLowerBound = qualifyingCount >= slab.minCount;
    const inUpperBound = slab.maxCount === null || qualifyingCount <= slab.maxCount;
    if (inLowerBound && inUpperBound) return slab;
  }
  return null;
}

export function selectIncomeSlab(
  cumulativeInterest: Prisma.Decimal | string | number,
  slabs: IncomeSlabFacts[],
): IncomeSlabFacts | null {
  const amount = dec(cumulativeInterest);
  const active = slabs.filter((s) => s.isActive);
  for (const slab of active) {
    const aboveMin = amount.gte(slab.minAmount);
    const belowMax = slab.maxAmount === null || amount.lte(slab.maxAmount);
    if (aboveMin && belowMax) return slab;
  }
  return null;
}

/**
 * Combine referral-count and interest-income basis points per policy formula.
 * MULTIPLY (default per Q10): effective = round(a * b / 10000). Keeps
 * commission bounded because both are < 10000 bps in realistic policies.
 * ADD is only valid when the admin explicitly configured it (FRD caveat).
 */
export function combineBps(formula: CombineFormula, a: Bps, b: Bps): Bps {
  switch (formula) {
    case 'MULTIPLY':
      return Math.round((a * b) / BPS_SCALE);
    case 'MAX':
      return Math.max(a, b);
    case 'MIN':
      return Math.min(a, b);
    case 'ADD':
      return a + b;
  }
}

export interface ComputeInput {
  policy: PolicyFacts;
  qualifyingReferralCount: number;
  cumulativeInterestForReferee: Prisma.Decimal | string | number;
  interestInThisEvent: Prisma.Decimal | string | number;
}

/**
 * Pure: given policy + facts, return the commission computation.
 * Rounds commission DOWN to 2dp so we never over-credit.
 * Returns null if no matching slab (e.g. referrer has 0 qualifying referrals
 * under a REFERRAL_COUNT policy whose slabs start at 1).
 */
export function computeCommission(input: ComputeInput): CommissionComputation | null {
  const { policy, qualifyingReferralCount, cumulativeInterestForReferee, interestInThisEvent } = input;
  const interest = dec(interestInThisEvent);

  if (interest.lte(ZERO)) {
    return null;
  }

  const referralSlab =
    policy.method === 'INTEREST_INCOME'
      ? null
      : selectReferralSlab(qualifyingReferralCount, policy.referralSlabs);

  const incomeSlab =
    policy.method === 'REFERRAL_COUNT'
      ? null
      : selectIncomeSlab(cumulativeInterestForReferee, policy.incomeSlabs);

  let effectiveBps: Bps;
  switch (policy.method) {
    case 'REFERRAL_COUNT':
      if (!referralSlab) return null;
      effectiveBps = referralSlab.percentBps;
      break;
    case 'INTEREST_INCOME':
      if (!incomeSlab) return null;
      effectiveBps = incomeSlab.percentBps;
      break;
    case 'COMBINED':
      if (!referralSlab || !incomeSlab) return null;
      effectiveBps = combineBps(policy.combineFormula, referralSlab.percentBps, incomeSlab.percentBps);
      break;
  }

  if (effectiveBps <= 0) return null;

  // commission = interest * bps / 10000, rounded DOWN to 2dp
  const commissionEarned = interest
    .mul(effectiveBps)
    .div(BPS_SCALE)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);

  if (commissionEarned.lte(ZERO)) return null;

  return {
    referralSlabId: referralSlab?.id ?? null,
    incomeSlabId: incomeSlab?.id ?? null,
    referralBps: referralSlab?.percentBps ?? null,
    incomeBps: incomeSlab?.percentBps ?? null,
    effectiveBps,
    commissionEarned,
    methodUsed: policy.method,
  };
}

/**
 * Build a reversal computation: given the original commission and the fraction
 * of interest that is being reversed, compute the clawback amount (negative).
 * E.g. a ₹1,000 interest payment that earned ₹200 commission, now a ₹400
 * refund of interest → ₹80 clawback (40% of ₹200).
 */
export function computeReversal(input: {
  originalCommission: Prisma.Decimal | string | number;
  originalInterest: Prisma.Decimal | string | number;
  reversedInterest: Prisma.Decimal | string | number;
}): Prisma.Decimal {
  const originalCommission = dec(input.originalCommission);
  const originalInterest = dec(input.originalInterest);
  const reversedInterest = dec(input.reversedInterest);
  if (originalInterest.lte(ZERO)) return ZERO;
  if (reversedInterest.lte(ZERO)) return ZERO;

  const clawFraction = reversedInterest.div(originalInterest);
  const claw = originalCommission.mul(clawFraction).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
  return claw.neg();
}
