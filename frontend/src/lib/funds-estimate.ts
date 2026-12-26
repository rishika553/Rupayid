import type { RepaymentFrequency } from '@/lib/types';

/** Mirrors backend estimateFlatInterest + quoteRepayment. The server quote is authoritative. */
export function estimateRepayment(principal: number, annualRate: number, frequency: RepaymentFrequency, count: number) {
  if (!(principal > 0) || !(count >= 1) || !Number.isFinite(annualRate) || annualRate < 0) return null;
  const years = frequency === 'MONTHLY' ? count / 12 : frequency === 'WEEKLY' ? (count * 7) / 365 : count / 365;
  const interest = Math.round(principal * annualRate * years * 100) / 100;
  const total = Math.round((principal + interest) * 100) / 100;
  // ONE_TIME: a single payment of the full total.
  return { interest, total, emi: frequency === 'ONE_TIME' ? total : Math.round((total / count) * 100) / 100 };
}

export const FREQUENCY_LABEL: Record<RepaymentFrequency, string> = {
  MONTHLY: 'Monthly EMI',
  WEEKLY: 'Weekly EMI',
  DAILY: 'Daily EMI',
  ONE_TIME: 'Days (pay funds + interest after N days)',
};
export const FREQUENCY_UNIT: Record<RepaymentFrequency, string> = { MONTHLY: 'months', WEEKLY: 'weeks', DAILY: 'days', ONE_TIME: 'days' };

/** Repayment choices a customer can pick when requesting funds. */
export const REQUEST_FREQUENCIES: RepaymentFrequency[] = ['MONTHLY', 'WEEKLY', 'ONE_TIME'];

/** Allowed duration for the chosen plan; ONE_TIME counts days until the single payment (1–365). */
export function durationRange(min: number, max: number, frequency: RepaymentFrequency) {
  return frequency === 'ONE_TIME' ? { min: 1, max: 365 } : { min, max };
}
