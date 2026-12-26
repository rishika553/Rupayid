import { Prisma } from '@prisma/client';

export type RepaymentFrequency = 'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME';

export interface QuoteInput {
  principal: Prisma.Decimal | string | number;
  // Admin-decided total interest for the full tenure. For the flat-interest
  // model the full amount is spread equally across all installments along
  // with the principal.
  interestAmount: Prisma.Decimal | string | number;
  frequency: RepaymentFrequency;
  // Number of installments in the chosen frequency (e.g. 3 monthly, 8 weekly, 60 daily).
  // For ONE_TIME this is the number of days until the single payment is due.
  installmentCount: number;
  startDate?: Date;
}

export interface QuoteInstallment {
  sequence: number;
  dueDate: Date;
  amount: Prisma.Decimal;
}

export interface QuoteResult {
  principal: Prisma.Decimal;
  interestAmount: Prisma.Decimal;
  totalPayable: Prisma.Decimal;
  installmentCount: number;
  installmentAmount: Prisma.Decimal; // rounded; the last installment carries any remainder
  frequency: RepaymentFrequency;
  installments: QuoteInstallment[];
}

/**
 * Equal-installment flat-interest calculator. The admin sets a fixed interest
 * amount for the application at approval; (principal + interest) is split
 * equally across the installment count. Each installment is rounded to the
 * nearest paisa; the final installment absorbs the rounding remainder so the
 * sum equals the total payable exactly.
 */
export function quoteRepayment(input: QuoteInput): QuoteResult {
  const principal = toDecimal(input.principal);
  const interestAmount = toDecimal(input.interestAmount);
  const count = Math.max(1, Math.floor(input.installmentCount));
  if (!Number.isFinite(count) || count < 1) {
    throw new Error('installmentCount must be a positive integer');
  }
  if (principal.lte(0)) {
    throw new Error('principal must be greater than zero');
  }
  if (interestAmount.lt(0)) {
    throw new Error('interestAmount cannot be negative');
  }

  const totalPayable = principal.add(interestAmount);
  const start = input.startDate ?? new Date();
  if (input.frequency === 'ONE_TIME') {
    return {
      principal,
      interestAmount,
      totalPayable,
      installmentCount: 1,
      installmentAmount: totalPayable,
      frequency: input.frequency,
      installments: [{ sequence: 1, dueDate: addFrequency(start, 'DAILY', count), amount: totalPayable }],
    };
  }
  const perInstallment = totalPayable.div(count).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const base = perInstallment.mul(count - 1);
  const lastInstallment = totalPayable.sub(base).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const installments: QuoteInstallment[] = [];
  for (let i = 1; i <= count; i += 1) {
    installments.push({
      sequence: i,
      dueDate: addFrequency(start, input.frequency, i),
      amount: i === count ? lastInstallment : perInstallment,
    });
  }

  return {
    principal,
    interestAmount,
    totalPayable,
    installmentCount: count,
    installmentAmount: perInstallment,
    frequency: input.frequency,
    installments,
  };
}

/**
 * Default interest from the product's flat annual rate, used for the customer
 * estimate and to pre-fill the admin approval. The admin may still change the
 * amount at approval; the approved amount is snapshotted and never recomputed.
 * MONTHLY matches the historical `amount × rate × months / 12` quote.
 */
export function estimateFlatInterest(
  principal: Prisma.Decimal | string | number,
  annualRate: Prisma.Decimal | string | number,
  frequency: RepaymentFrequency,
  installmentCount: number,
): Prisma.Decimal {
  const base = toDecimal(principal).mul(toDecimal(annualRate)).mul(Math.max(0, Math.floor(installmentCount)));
  // ONE_TIME counts days, like DAILY.
  const yearly = frequency === 'MONTHLY' ? base.div(12) : frequency === 'WEEKLY' ? base.mul(7).div(365) : base.div(365);
  return yearly.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function toDecimal(value: Prisma.Decimal | string | number): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) return value;
  return new Prisma.Decimal(String(value));
}

function addFrequency(start: Date, frequency: RepaymentFrequency, steps: number): Date {
  const next = new Date(start.getTime());
  switch (frequency) {
    case 'MONTHLY': {
      const day = next.getDate();
      next.setMonth(next.getMonth() + steps);
      // If the target month is shorter, JS rolls over; clamp to last day of intended month.
      if (next.getDate() < day) {
        next.setDate(0);
      }
      return next;
    }
    case 'WEEKLY':
      next.setDate(next.getDate() + steps * 7);
      return next;
    case 'DAILY':
    case 'ONE_TIME':
      next.setDate(next.getDate() + steps);
      return next;
    default: {
      const exhaustive: never = frequency;
      throw new Error(`Unsupported frequency: ${String(exhaustive)}`);
    }
  }
}
