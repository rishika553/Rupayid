/** Shown beside every referral code field at sign-up. */
export const REFERRAL_CODE_HINT =
  'You need a valid referral code to request funds. It can only be added while creating your account.';

export function isReferralCode(value: string): boolean {
  return /^RAP-[A-Z0-9]{8}$/i.test(value.trim());
}

export type SuccessConditions = { kycApproved: boolean; fundsDisbursed: boolean; firstEmiPaid: boolean };

/** Customer-facing sentence built from the admin's reward conditions. */
export function successConditionsText(conditions?: SuccessConditions | null): string {
  const c = conditions ?? { kycApproved: true, fundsDisbursed: true, firstEmiPaid: true };
  const steps = [
    c.kycApproved ? 'completes KYC' : null,
    c.fundsDisbursed ? 'receives their funds' : null,
    c.firstEmiPaid ? 'pays their first EMI' : null,
  ].filter(Boolean) as string[];
  if (!steps.length) return 'You earn a reward as soon as your friend signs up with your code.';
  const joined = steps.length === 1 ? steps[0] : `${steps.slice(0, -1).join(', ')} and ${steps[steps.length - 1]}`;
  return `You earn a reward once your friend ${joined}.`;
}
