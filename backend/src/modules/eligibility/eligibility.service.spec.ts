import { NotFoundException } from '@nestjs/common';
import { EligibilityService } from './eligibility.service';

function service(overrides?: {
  product?: Record<string, unknown> | null;
  user?: Record<string, unknown> | null;
  rules?: Array<Record<string, unknown>>;
  referralCount?: number;
  kycStatus?: string;
  joinedWithCode?: boolean;
}) {
  const product = overrides?.product === undefined
    ? {
        id: 'prod-1',
        isActive: true,
        name: 'Personal Loan',
        description: null,
        minAmount: '50000',
        maxAmount: '200000',
        minTenureMonths: 6,
        maxTenureMonths: 12,
        baseInterestRate: '0.12',
        insuranceRate: null,
        penaltyRate: null,
        rules: {},
      }
    : overrides.product;
  const created: Array<Record<string, unknown>> = [];
  const prisma = {
    loanProduct: {
      findUnique: jest.fn(async () => product),
    },
    referral: {
      count: jest.fn(async () => overrides?.referralCount ?? 6),
      findUnique: jest.fn(async () => (overrides?.joinedWithCode === false ? null : { id: 'ref-1' })),
    },
    systemSetting: {
      findUnique: jest.fn(async () => null),
    },
    user: {
      findUnique: jest.fn(async () =>
        overrides?.user === undefined
          ? {
              id: 'user-1',
              profile: {
                dateOfBirth: new Date('1990-01-15'),
                yearlyIncome: 600000,
                creditScore: 710,
                city: 'Mumbai',
                pincode: '400001',
                occupation: 'salaried',
              },
              kycApplications: [],
            }
          : overrides.user,
      ),
    },
    eligibilityRule: {
      findMany: jest.fn(async () => overrides?.rules ?? [
        {
          id: 'rule-age',
          key: 'min_age',
          ruleType: 'AGE',
          operator: 'GREATER_THAN_OR_EQUAL',
          value: 21,
          version: 1,
          appliedVersionId: 'ver-age',
          versions: [
            {
              id: 'ver-age',
              version: 1,
              status: 'ACTIVE',
              ruleJson: { key: 'min_age', ruleType: 'AGE', operator: 'GREATER_THAN_OR_EQUAL', value: 21 },
            },
          ],
        },
      ]),
    },
    kycApplication: { findFirst: jest.fn(async () => ({ status: overrides?.kycStatus ?? 'APPROVED' })) },
    eligibilityEvaluation: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return data;
      }),
    },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(prisma));
  const loanProducts = {
    isOfferedToCustomers: jest.fn((row: { isActive?: boolean }) => row.isActive === true),
    toCustomerProduct: jest.fn(() => ({
      id: 'prod-1',
      name: 'Personal Loan',
      description: null,
      minAmount: '50000',
      maxAmount: '200000',
      minTenureMonths: 6,
      maxTenureMonths: 12,
      tenureOptions: [6, 12],
      interest: { annualRate: '0.12' },
      fees: {},
      eligibilityRequirements: [],
      isActive: true,
    })),
  };
  const audit = { log: jest.fn() };
  return {
    created,
    audit,
    prisma,
    svc: new EligibilityService(prisma as never, loanProducts as never, audit as never),
  };
}

describe('EligibilityService.evaluate', () => {
  it('returns a customer-safe eligible result and stores versioned snapshots', async () => {
    const { svc, created, audit } = service();
    const result = await svc.evaluate('user-1', 'prod-1');
    expect(result.eligible).toBe(true);
    expect(result.status).toBe('ELIGIBLE');
    // Joined with a code, 6 successful referrals: 10,000 + 6 × 5,000, below the product maximum.
    expect(result.eligibleAmount).toBe('40000');
    expect(result.availableTenure).toEqual([6, 12]);
    expect(result.reference).toBeTruthy();
    expect(JSON.stringify(result)).not.toMatch(/min_age|GREATER_THAN|ruleJson|creditScore/);
    expect(created.some((row) => row.ruleVersionId === 'ver-age')).toBe(true);
    expect(created.some((row) => row.id === result.reference)).toBe(true);
    expect(audit.log).toHaveBeenCalled();
  });

  it('asks for more information when a required fact is missing', async () => {
    const { svc } = service({
      user: {
        profile: { yearlyIncome: null, city: 'Mumbai', dateOfBirth: new Date('1990-01-15'), creditScore: 710 },
        kycApplications: [],
      },
      rules: [
        {
          id: 'rule-income',
          key: 'min_income',
          ruleType: 'INCOME',
          operator: 'GREATER_THAN_OR_EQUAL',
          value: 15000,
          version: 1,
          appliedVersionId: null,
          versions: [{ id: 'ver-income', version: 1, status: 'ACTIVE', ruleJson: null }],
        },
      ],
    });
    await expect(svc.evaluate('user-1', 'prod-1')).resolves.toMatchObject({
      eligible: false,
      status: 'ADDITIONAL_INFORMATION_REQUIRED',
      category: 'INCOME',
    });
  });

  it('uses the monthly income declared on the application when the profile has none', async () => {
    const incomeRule = {
      id: 'rule-income',
      key: 'min_income',
      ruleType: 'INCOME',
      operator: 'GREATER_THAN_OR_EQUAL',
      value: 15000,
      version: 1,
      appliedVersionId: null,
      versions: [{ id: 'ver-income', version: 1, status: 'ACTIVE', ruleJson: null }],
    };
    const user = {
      profile: { yearlyIncome: null, city: 'Mumbai', dateOfBirth: new Date('1990-01-15') },
      kycApplications: [],
    };
    const { svc } = service({ user, rules: [incomeRule] });
    await expect(svc.evaluate('user-1', 'prod-1', { monthlyIncome: 40000 })).resolves.toMatchObject({
      eligible: true,
      status: 'ELIGIBLE',
    });
    await expect(svc.evaluate('user-1', 'prod-1', { monthlyIncome: 9000 })).resolves.toMatchObject({
      eligible: false,
      status: 'NOT_ELIGIBLE',
      category: 'INCOME',
    });
  });

  it('shows the friendly KYC message until KYC is approved', async () => {
    const { svc } = service({ kycStatus: 'SUBMITTED' });
    const result = await svc.evaluate('user-1', 'prod-1');
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe(
      'Please complete your KYC first. Once submitted, our team will review your details. You can apply for funds after successful verification.',
    );
  });

  const limitFor = (overrides: Parameters<typeof service>[0]) => {
    const { svc, prisma } = service(overrides);
    Object.assign(prisma, { loanApplication: { findFirst: jest.fn(async () => null) } });
    return svc.fundsLimit('user-1');
  };

  it.each([[0, 10000], [1, 15000], [2, 20000], [3, 25000]])(
    'gives a customer who joined with a code and has %i successful referrals ₹%i',
    async (referralCount, maxAmount) => {
      await expect(limitFor({ referralCount })).resolves.toMatchObject({
        basis: 'REFERRAL_CODE', maxAmount, canRequestFunds: true, reason: null,
        nextTier: { referralsNeeded: 1, maxAmount: maxAmount + 5000 },
      });
    },
  );

  it('blocks a new customer without a code, however many friends they refer', async () => {
    const limit = await limitFor({ joinedWithCode: false, referralCount: 3 });
    expect(limit).toMatchObject({ basis: 'NO_REFERRAL_CODE', maxAmount: 0, canRequestFunds: false });
    expect(limit.reason).toMatch(/registered with a valid referral code/);
    const { svc } = service({ joinedWithCode: false, referralCount: 3 });
    await expect(svc.evaluate('user-1', 'prod-1')).resolves.toMatchObject({ eligible: false, category: 'REFERRAL', eligibleAmount: null });
  });

  it('keeps the earlier tiers for accounts that existed before the rule', async () => {
    const user = { legacyFundsRule: true };
    const none = await limitFor({ joinedWithCode: false, referralCount: 0, user });
    expect(none.reason).toMatch(/Refer 1 friend to unlock funds up to ₹10,000/);
    await expect(limitFor({ joinedWithCode: false, referralCount: 2, user })).resolves.toMatchObject({
      basis: 'EXISTING_ACCOUNT', maxAmount: 15000, canRequestFunds: true,
    });
  });

  it('hides inactive products', async () => {
    const { svc } = service({ product: { id: 'prod-off', isActive: false } });
    await expect(svc.evaluate('user-1', 'prod-off')).rejects.toBeInstanceOf(NotFoundException);
  });
});
