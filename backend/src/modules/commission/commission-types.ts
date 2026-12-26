import { Prisma } from '@prisma/client';

export type Bps = number;

export const BPS_SCALE = 10_000;

export interface ReferralSlabFacts {
  id: string;
  minCount: number;
  maxCount: number | null;
  percentBps: Bps;
  isActive: boolean;
}

export interface IncomeSlabFacts {
  id: string;
  minAmount: Prisma.Decimal;
  maxAmount: Prisma.Decimal | null;
  percentBps: Bps;
  isActive: boolean;
}

export type CommissionMethod = 'REFERRAL_COUNT' | 'INTEREST_INCOME' | 'COMBINED';
export type CombineFormula = 'MULTIPLY' | 'MAX' | 'MIN' | 'ADD';

export interface PolicyFacts {
  id: string;
  version: number;
  method: CommissionMethod;
  combineFormula: CombineFormula;
  referralSlabs: ReferralSlabFacts[];
  incomeSlabs: IncomeSlabFacts[];
}

export interface CommissionComputation {
  referralSlabId: string | null;
  incomeSlabId: string | null;
  referralBps: Bps | null;
  incomeBps: Bps | null;
  effectiveBps: Bps;
  commissionEarned: Prisma.Decimal;
  methodUsed: CommissionMethod;
}
