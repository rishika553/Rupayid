import { Prisma } from '@prisma/client';
import { estimateFlatInterest, quoteRepayment } from './interest-calculator';

describe('quoteRepayment (equal-installment flat interest)', () => {
  it('splits principal + interest equally across monthly installments', () => {
    const result = quoteRepayment({
      principal: 10000,
      interestAmount: 900,
      frequency: 'MONTHLY',
      installmentCount: 3,
      startDate: new Date('2026-01-15'),
    });
    expect(result.totalPayable.toString()).toBe('10900');
    expect(result.installmentAmount.toFixed(2)).toBe('3633.33');
    // Last installment absorbs the rounding remainder so the sum is exact.
    const sum = result.installments.reduce((acc, row) => acc.add(row.amount), new Prisma.Decimal(0));
    expect(sum.toFixed(2)).toBe('10900.00');
    expect(result.installments).toHaveLength(3);
    expect(result.installments[0].dueDate.toISOString().slice(0, 10)).toBe('2026-02-15');
    expect(result.installments[2].dueDate.toISOString().slice(0, 10)).toBe('2026-04-15');
  });

  it('supports weekly cadence', () => {
    const result = quoteRepayment({
      principal: 8000,
      interestAmount: 800,
      frequency: 'WEEKLY',
      installmentCount: 4,
      startDate: new Date('2026-01-01'),
    });
    expect(result.installmentAmount.toFixed(2)).toBe('2200.00');
    expect(result.installments[0].dueDate.toISOString().slice(0, 10)).toBe('2026-01-08');
    expect(result.installments[3].dueDate.toISOString().slice(0, 10)).toBe('2026-01-29');
  });

  it('supports daily cadence', () => {
    const result = quoteRepayment({
      principal: 3000,
      interestAmount: 150,
      frequency: 'DAILY',
      installmentCount: 30,
      startDate: new Date('2026-01-01'),
    });
    expect(result.installmentAmount.toFixed(2)).toBe('105.00');
    expect(result.installments).toHaveLength(30);
    expect(result.installments[29].dueDate.toISOString().slice(0, 10)).toBe('2026-01-31');
  });

  it('rejects non-positive principal and negative interest', () => {
    expect(() =>
      quoteRepayment({ principal: 0, interestAmount: 10, frequency: 'MONTHLY', installmentCount: 3 }),
    ).toThrow();
    expect(() =>
      quoteRepayment({ principal: 100, interestAmount: -1, frequency: 'MONTHLY', installmentCount: 3 }),
    ).toThrow();
  });

  it('handles zero interest cleanly', () => {
    const result = quoteRepayment({ principal: 1200, interestAmount: 0, frequency: 'MONTHLY', installmentCount: 3 });
    expect(result.totalPayable.toString()).toBe('1200');
    expect(result.installmentAmount.toFixed(2)).toBe('400.00');
  });
});

describe('estimateFlatInterest', () => {
  it('matches the 10,000 → 10,900 over 3 months example at 36% a year', () => {
    expect(estimateFlatInterest(10000, 0.36, 'MONTHLY', 3).toFixed(2)).toBe('900.00');
  });
  it('scales by days for weekly and daily plans', () => {
    expect(estimateFlatInterest(10000, 0.365, 'WEEKLY', 4).toFixed(2)).toBe('280.00');
    expect(estimateFlatInterest(10000, 0.365, 'DAILY', 30).toFixed(2)).toBe('300.00');
  });
});

describe('one-time repayment', () => {
  it('charges interest for the days and collects funds + interest once at the end', () => {
    const start = new Date('2026-01-01T00:00:00Z');
    const interest = estimateFlatInterest(10000, 0.365, 'ONE_TIME', 15);
    expect(interest.toFixed(2)).toBe('150.00');
    const quote = quoteRepayment({ principal: 10000, interestAmount: interest, frequency: 'ONE_TIME', installmentCount: 15, startDate: start });
    expect(quote.installmentCount).toBe(1);
    expect(quote.installments).toHaveLength(1);
    expect(quote.installments[0].amount.toFixed(2)).toBe('10150.00');
    expect(quote.installments[0].dueDate.toISOString().slice(0, 10)).toBe('2026-01-16');
  });
});
