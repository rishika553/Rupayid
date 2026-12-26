import { Prisma } from '@prisma/client';
import {
  combineBps,
  computeCommission,
  computeReversal,
  selectIncomeSlab,
  selectReferralSlab,
} from './commission-engine';
import { IncomeSlabFacts, PolicyFacts, ReferralSlabFacts } from './commission-types';

const d = (v: string | number) => new Prisma.Decimal(v);

const defaultReferralSlabs: ReferralSlabFacts[] = [
  { id: 'r-a', minCount: 1, maxCount: 2, percentBps: 1000, isActive: true },
  { id: 'r-b', minCount: 3, maxCount: 5, percentBps: 1500, isActive: true },
  { id: 'r-c', minCount: 6, maxCount: 10, percentBps: 2000, isActive: true },
  { id: 'r-d', minCount: 11, maxCount: null, percentBps: 2500, isActive: true },
];

const defaultIncomeSlabs: IncomeSlabFacts[] = [
  { id: 'i-a', minAmount: d('0'), maxAmount: d('1000'), percentBps: 1000, isActive: true },
  { id: 'i-b', minAmount: d('1000.01'), maxAmount: d('5000'), percentBps: 1500, isActive: true },
  { id: 'i-c', minAmount: d('5000.01'), maxAmount: d('20000'), percentBps: 2000, isActive: true },
  { id: 'i-d', minAmount: d('20000.01'), maxAmount: null, percentBps: 2500, isActive: true },
];

const basePolicy = (overrides: Partial<PolicyFacts> = {}): PolicyFacts => ({
  id: 'p-1',
  version: 1,
  method: 'REFERRAL_COUNT',
  combineFormula: 'MULTIPLY',
  referralSlabs: defaultReferralSlabs,
  incomeSlabs: defaultIncomeSlabs,
  ...overrides,
});

describe('selectReferralSlab', () => {
  it('returns null for 0 qualifying referrals (no slab starts at 0)', () => {
    expect(selectReferralSlab(0, defaultReferralSlabs)).toBeNull();
  });

  it('picks the right slab at boundary 1, 3, 6, 11', () => {
    expect(selectReferralSlab(1, defaultReferralSlabs)?.id).toBe('r-a');
    expect(selectReferralSlab(2, defaultReferralSlabs)?.id).toBe('r-a');
    expect(selectReferralSlab(3, defaultReferralSlabs)?.id).toBe('r-b');
    expect(selectReferralSlab(5, defaultReferralSlabs)?.id).toBe('r-b');
    expect(selectReferralSlab(6, defaultReferralSlabs)?.id).toBe('r-c');
    expect(selectReferralSlab(10, defaultReferralSlabs)?.id).toBe('r-c');
    expect(selectReferralSlab(11, defaultReferralSlabs)?.id).toBe('r-d');
    expect(selectReferralSlab(9999, defaultReferralSlabs)?.id).toBe('r-d');
  });

  it('ignores inactive slabs', () => {
    const inactivated = defaultReferralSlabs.map((s) =>
      s.id === 'r-a' ? { ...s, isActive: false } : s,
    );
    expect(selectReferralSlab(1, inactivated)).toBeNull();
    expect(selectReferralSlab(3, inactivated)?.id).toBe('r-b');
  });
});

describe('selectIncomeSlab', () => {
  it('picks boundaries 1, 1000, 1000.01, 5000, 20000.01', () => {
    expect(selectIncomeSlab('1', defaultIncomeSlabs)?.id).toBe('i-a');
    expect(selectIncomeSlab('1000', defaultIncomeSlabs)?.id).toBe('i-a');
    expect(selectIncomeSlab('1000.01', defaultIncomeSlabs)?.id).toBe('i-b');
    expect(selectIncomeSlab('5000', defaultIncomeSlabs)?.id).toBe('i-b');
    expect(selectIncomeSlab('5000.01', defaultIncomeSlabs)?.id).toBe('i-c');
    expect(selectIncomeSlab('20000', defaultIncomeSlabs)?.id).toBe('i-c');
    expect(selectIncomeSlab('20000.01', defaultIncomeSlabs)?.id).toBe('i-d');
    expect(selectIncomeSlab('99999999', defaultIncomeSlabs)?.id).toBe('i-d');
  });
});

describe('combineBps', () => {
  it('MULTIPLY: 20% × 15% = 3% (2000 × 1500 / 10000 = 300)', () => {
    expect(combineBps('MULTIPLY', 2000, 1500)).toBe(300);
  });

  it('MAX returns the larger', () => {
    expect(combineBps('MAX', 2000, 1500)).toBe(2000);
    expect(combineBps('MAX', 500, 1500)).toBe(1500);
  });

  it('MIN returns the smaller', () => {
    expect(combineBps('MIN', 2000, 1500)).toBe(1500);
  });

  it('ADD sums (FRD caveat: only with explicit opt-in)', () => {
    expect(combineBps('ADD', 2000, 1500)).toBe(3500);
  });
});

describe('computeCommission — REFERRAL_COUNT method', () => {
  it('first qualifying referral trips 10% slab', () => {
    const result = computeCommission({
      policy: basePolicy(),
      qualifyingReferralCount: 1,
      cumulativeInterestForReferee: '0',
      interestInThisEvent: '1000',
    });
    expect(result).not.toBeNull();
    expect(result!.referralSlabId).toBe('r-a');
    expect(result!.effectiveBps).toBe(1000);
    expect(result!.commissionEarned.toFixed(2)).toBe('100.00');
  });

  it('third referral promotes to 15% slab', () => {
    const result = computeCommission({
      policy: basePolicy(),
      qualifyingReferralCount: 3,
      cumulativeInterestForReferee: '0',
      interestInThisEvent: '1000',
    });
    expect(result!.referralSlabId).toBe('r-b');
    expect(result!.commissionEarned.toFixed(2)).toBe('150.00');
  });

  it('tenth referral is in r-c (6..10) at 20%', () => {
    const result = computeCommission({
      policy: basePolicy(),
      qualifyingReferralCount: 10,
      cumulativeInterestForReferee: '0',
      interestInThisEvent: '2500',
    });
    expect(result!.referralSlabId).toBe('r-c');
    expect(result!.commissionEarned.toFixed(2)).toBe('500.00');
  });

  it('returns null when there is no qualifying referral', () => {
    const result = computeCommission({
      policy: basePolicy(),
      qualifyingReferralCount: 0,
      cumulativeInterestForReferee: '0',
      interestInThisEvent: '1000',
    });
    expect(result).toBeNull();
  });

  it('returns null when interest is zero', () => {
    const result = computeCommission({
      policy: basePolicy(),
      qualifyingReferralCount: 5,
      cumulativeInterestForReferee: '0',
      interestInThisEvent: '0',
    });
    expect(result).toBeNull();
  });

  it('partial interest collection (₹250 out of ₹1000 agreed) at 20% → ₹50', () => {
    const result = computeCommission({
      policy: basePolicy(),
      qualifyingReferralCount: 6,
      cumulativeInterestForReferee: '0',
      interestInThisEvent: '250',
    });
    expect(result!.commissionEarned.toFixed(2)).toBe('50.00');
  });

  it('rounds commission DOWN, never over-credits', () => {
    // 10% of 99.99 = 9.999 → should round DOWN to 9.99
    const result = computeCommission({
      policy: basePolicy(),
      qualifyingReferralCount: 1,
      cumulativeInterestForReferee: '0',
      interestInThisEvent: '99.99',
    });
    expect(result!.commissionEarned.toFixed(2)).toBe('9.99');
  });
});

describe('computeCommission — INTEREST_INCOME method', () => {
  const policy = basePolicy({ method: 'INTEREST_INCOME' });

  it('selects slab from cumulative, not current event amount', () => {
    const result = computeCommission({
      policy,
      qualifyingReferralCount: 0,
      cumulativeInterestForReferee: '5500',
      interestInThisEvent: '100',
    });
    // cumulative is in slab i-c (5000.01..20000) → 20%
    expect(result!.incomeSlabId).toBe('i-c');
    expect(result!.effectiveBps).toBe(2000);
    expect(result!.commissionEarned.toFixed(2)).toBe('20.00');
  });

  it('boundary ₹1000.01 lands in i-b (15%)', () => {
    const result = computeCommission({
      policy,
      qualifyingReferralCount: 0,
      cumulativeInterestForReferee: '1000.01',
      interestInThisEvent: '200',
    });
    expect(result!.incomeSlabId).toBe('i-b');
    expect(result!.commissionEarned.toFixed(2)).toBe('30.00');
  });
});

describe('computeCommission — COMBINED method with MULTIPLY (Q10 default)', () => {
  const policy = basePolicy({ method: 'COMBINED', combineFormula: 'MULTIPLY' });

  it('20% × 15% effective = 3% (rounded bps = 300)', () => {
    const result = computeCommission({
      policy,
      qualifyingReferralCount: 10, // r-c 20%
      cumulativeInterestForReferee: '2000', // i-b 15%
      interestInThisEvent: '1000',
    });
    expect(result!.referralBps).toBe(2000);
    expect(result!.incomeBps).toBe(1500);
    expect(result!.effectiveBps).toBe(300);
    expect(result!.commissionEarned.toFixed(2)).toBe('30.00');
  });

  it('returns null when either slab fails to match', () => {
    const result = computeCommission({
      policy,
      qualifyingReferralCount: 0, // no referral slab matches at 0
      cumulativeInterestForReferee: '2000',
      interestInThisEvent: '1000',
    });
    expect(result).toBeNull();
  });
});

describe('computeReversal', () => {
  it('full reversal → full clawback (negative)', () => {
    const claw = computeReversal({
      originalCommission: '200',
      originalInterest: '1000',
      reversedInterest: '1000',
    });
    expect(claw.toFixed(2)).toBe('-200.00');
  });

  it('partial 40% reversal of ₹1000 interest with ₹200 commission → -₹80', () => {
    const claw = computeReversal({
      originalCommission: '200',
      originalInterest: '1000',
      reversedInterest: '400',
    });
    expect(claw.toFixed(2)).toBe('-80.00');
  });

  it('zero reversal returns zero', () => {
    expect(
      computeReversal({
        originalCommission: '200',
        originalInterest: '1000',
        reversedInterest: '0',
      }).toFixed(2),
    ).toBe('0.00');
  });

  it('rounds DOWN so we never over-return to the platform', () => {
    // 1/3 of 100 → 33.33333... → clawback should be -33.33 (round down of abs → more lenient to referrer)
    const claw = computeReversal({
      originalCommission: '100',
      originalInterest: '300',
      reversedInterest: '100',
    });
    expect(claw.toFixed(2)).toBe('-33.33');
  });
});
