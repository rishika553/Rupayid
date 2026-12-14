export type ReferralTier = {
  minReferrals: number;
  maxAmount: number;
  label: string;
  nextMilestone: { referralsNeeded: number; maxAmount: number } | null;
};

const TIERS: Array<{ minReferrals: number; maxAmount: number; label: string }> = [
  { minReferrals: 0, maxAmount: 10_000, label: 'Starter' },
  { minReferrals: 1, maxAmount: 25_000, label: 'Supporter' },
  { minReferrals: 3, maxAmount: 50_000, label: 'Advocate' },
  { minReferrals: 6, maxAmount: 100_000, label: 'Champion' },
];

export function referralTierForCount(count: number): ReferralTier {
  const safe = Math.max(0, Math.floor(count));
  let current = TIERS[0];
  for (const tier of TIERS) {
    if (safe >= tier.minReferrals) current = tier;
  }
  const currentIndex = TIERS.indexOf(current);
  const next = TIERS[currentIndex + 1];
  return {
    minReferrals: current.minReferrals,
    maxAmount: current.maxAmount,
    label: current.label,
    nextMilestone: next
      ? { referralsNeeded: next.minReferrals - safe, maxAmount: next.maxAmount }
      : null,
  };
}

export function referralTierTable() {
  return TIERS;
}
