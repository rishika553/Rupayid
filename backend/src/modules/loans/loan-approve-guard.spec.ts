import { BadRequestException } from '@nestjs/common';
import { LoansService } from './loans.service';

/**
 * Covers assertApprovalWithinProduct. The admin picks the frequency and the
 * installment count (or days) at approval, so product limits do not apply.
 */
function callGuard(
  product: unknown,
  data: {
    approvedTenure: number;
    interestAmount?: number;
    repaymentFrequency?: 'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME';
  },
) {
  const svc = new LoansService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return (svc as unknown as {
    assertApprovalWithinProduct: (p: unknown, d: typeof data) => void;
  }).assertApprovalWithinProduct(product, data);
}

describe('LoansService.assertApprovalWithinProduct', () => {
  const monthlyOnlyProduct = {
    allowedFrequencies: ['MONTHLY'],
    minTenureMonths: 3,
    maxTenureMonths: 6,
  };

  it('lets the admin choose a frequency the product does not list', () => {
    expect(() =>
      callGuard(monthlyOnlyProduct, { approvedTenure: 4, repaymentFrequency: 'WEEKLY' }),
    ).not.toThrow();
  });

  it('lets the admin choose an installment count outside the product range', () => {
    expect(() =>
      callGuard(monthlyOnlyProduct, { approvedTenure: 1, repaymentFrequency: 'MONTHLY' }),
    ).not.toThrow();
  });

  it('accepts a one-time repayment due in N days', () => {
    expect(() =>
      callGuard(monthlyOnlyProduct, { approvedTenure: 15, repaymentFrequency: 'ONE_TIME' }),
    ).not.toThrow();
  });

  it('rejects zero, fractional or over-365 counts', () => {
    expect(() => callGuard(monthlyOnlyProduct, { approvedTenure: 0 })).toThrow(BadRequestException);
    expect(() => callGuard(monthlyOnlyProduct, { approvedTenure: 2.5 })).toThrow(BadRequestException);
    expect(() =>
      callGuard(monthlyOnlyProduct, { approvedTenure: 366, repaymentFrequency: 'ONE_TIME' }),
    ).toThrow(BadRequestException);
  });

  it('rejects a negative interest amount', () => {
    expect(() =>
      callGuard(monthlyOnlyProduct, { approvedTenure: 6, interestAmount: -1 }),
    ).toThrow(BadRequestException);
  });

  it('allows zero interest', () => {
    expect(() =>
      callGuard(monthlyOnlyProduct, { approvedTenure: 6, interestAmount: 0 }),
    ).not.toThrow();
  });
});
