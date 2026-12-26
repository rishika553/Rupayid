import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { LoanProduct } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type CustomerLoanProduct = {
  id: string;
  name: string;
  description: string | null;
  minAmount: string;
  maxAmount: string;
  minTenureMonths: number;
  maxTenureMonths: number;
  tenureOptions: number[];
  allowedFrequencies: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>;
  /** Admin-configured installment counts per frequency; a missing key means any count in min..max. */
  durationOptions: Partial<Record<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME', number[]>>;
  isRepaymentEnabled: boolean;
  interest: {
    annualRate: string;
  };
  fees: {
    insuranceRate?: string;
    latePaymentRate?: string;
  };
  eligibilityRequirements: string[];
  isActive: boolean;
};

@Injectable()
export class LoanProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    const products = await this.prisma.loanProduct.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    return products.filter((product) => this.isOfferedToCustomers(product)).map((product) => this.toCustomerProduct(product));
  }

  async findAllIncludingInactive() {
    return this.prisma.loanProduct.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async findByCode(code: string) {
    const product = await this.prisma.loanProduct.findUnique({ where: { code } });
    if (!product || !this.isOfferedToCustomers(product)) {
      throw new NotFoundException('Loan product not found');
    }
    return this.toCustomerProduct(product);
  }

  async findById(id: string) {
    const product = await this.prisma.loanProduct.findUnique({ where: { id } });
    if (!product) throw new NotFoundException('Loan product not found');
    return product;
  }

  async findCustomerById(id: string) {
    const product = await this.prisma.loanProduct.findUnique({ where: { id } });
    if (!product || !this.isOfferedToCustomers(product)) {
      throw new NotFoundException('Loan product not found');
    }
    return this.toCustomerProduct(product);
  }

  async create(data: {
    code: string;
    name: string;
    description?: string;
    minAmount: number;
    maxAmount: number;
    minTenureMonths: number;
    maxTenureMonths: number;
    baseInterestRate: number;
    insuranceRate?: number;
    penaltyRate?: number;
    allowedFrequencies?: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>;
    tenureOptionsConfig?: Record<string, unknown>;
    isRepaymentEnabled?: boolean;
  }) {
    assertProductTerms(data);
    const { allowedFrequencies, tenureOptionsConfig, isRepaymentEnabled, ...core } = data;
    return this.prisma.loanProduct.create({
      data: {
        ...core,
        minAmount: core.minAmount,
        maxAmount: core.maxAmount,
        baseInterestRate: core.baseInterestRate,
        isActive: true,
        ...(allowedFrequencies ? { allowedFrequencies: allowedFrequencies as never } : {}),
        ...(tenureOptionsConfig ? { tenureOptionsConfig: tenureOptionsConfig as never } : {}),
        ...(isRepaymentEnabled != null ? { isRepaymentEnabled } : {}),
      },
    });
  }

  async update(id: string, data: Partial<{
    name: string;
    description: string;
    minAmount: number;
    maxAmount: number;
    minTenureMonths: number;
    maxTenureMonths: number;
    baseInterestRate: number;
    insuranceRate: number;
    penaltyRate: number;
    isActive: boolean;
    allowedFrequencies: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>;
    tenureOptionsConfig: Record<string, unknown>;
    isRepaymentEnabled: boolean;
  }>, actorId?: string) {
    return this.prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM loan_products WHERE id = ${id} FOR UPDATE`;
      const current = await db.loanProduct.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Loan product not found');
      assertProductTerms({ ...current, ...data });
      const { allowedFrequencies, tenureOptionsConfig, isRepaymentEnabled, ...core } = data;
      const updated = await db.loanProduct.update({
        where: { id },
        data: {
          ...core,
          ...(allowedFrequencies ? { allowedFrequencies: allowedFrequencies as never } : {}),
          ...(tenureOptionsConfig != null ? { tenureOptionsConfig: tenureOptionsConfig as never } : {}),
          ...(isRepaymentEnabled != null ? { isRepaymentEnabled } : {}),
        },
      });
      if (actorId) {
        // Approved requests keep their snapshotted terms; this log is the history of product settings.
        const before = current as unknown as Record<string, unknown>;
        const after = updated as unknown as Record<string, unknown>;
        const diff: Record<string, { from: unknown; to: unknown }> = {};
        for (const key of Object.keys(data)) {
          const from = before[key];
          const to = after[key];
          if (JSON.stringify(from) !== JSON.stringify(to)) diff[key] = { from, to };
        }
        if (Object.keys(diff).length) {
          await db.auditLog.create({
            data: {
              actionType: 'SETTING_CHANGED',
              entityType: 'LoanProduct',
              entityId: id,
              eventCategory: 'LOAN',
              actorIsAdminBoolean: true,
              changedById: actorId,
              message: `Funds product ${current.code} settings updated`,
              diffSummary: JSON.parse(JSON.stringify(diff)),
            },
          });
        }
      }
      return updated;
    });
  }

  isOfferedToCustomers(product: LoanProduct): boolean {
    if (!product.isActive) {
      return false;
    }
    const rules = parseRules(product.rules);
    if (rules.customerAvailable === false) {
      return false;
    }
    if (rules.internalOnly === true || rules.adminOnly === true) {
      return false;
    }
    return true;
  }

  toCustomerProduct(product: LoanProduct): CustomerLoanProduct {
    const rules = parseRules(product.rules);
    const fees: CustomerLoanProduct['fees'] = {};
    if (product.insuranceRate != null) {
      fees.insuranceRate = asDecimal(product.insuranceRate);
    }
    if (product.penaltyRate != null) {
      fees.latePaymentRate = asDecimal(product.penaltyRate);
    }
    const raw = product as unknown as {
      allowedFrequencies?: Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>;
      isRepaymentEnabled?: boolean;
    };
    const allowedFrequencies =
      Array.isArray(raw.allowedFrequencies) && raw.allowedFrequencies.length > 0
        ? raw.allowedFrequencies
        : (['MONTHLY'] as Array<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME'>);
    return {
      id: product.id,
      name: product.name,
      description: product.description,
      minAmount: asDecimal(product.minAmount),
      maxAmount: asDecimal(product.maxAmount),
      minTenureMonths: product.minTenureMonths,
      maxTenureMonths: product.maxTenureMonths,
      tenureOptions: tenureOptions(product.minTenureMonths, product.maxTenureMonths, rules),
      allowedFrequencies,
      durationOptions: parseDurationOptions(
        (product as unknown as { tenureOptionsConfig?: unknown }).tenureOptionsConfig,
        product.minTenureMonths,
        product.maxTenureMonths,
      ),
      isRepaymentEnabled: raw.isRepaymentEnabled !== false,
      interest: {
        annualRate: asDecimal(product.baseInterestRate),
      },
      fees,
      eligibilityRequirements: eligibilityRequirements(rules),
      isActive: product.isActive,
    };
  }
}

const FREQUENCIES = ['MONTHLY', 'WEEKLY', 'DAILY', 'ONE_TIME'] as const;

export function parseDurationOptions(
  config: unknown,
  min: number,
  max: number,
): Partial<Record<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME', number[]>> {
  const out: Partial<Record<'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME', number[]>> = {};
  if (!config || typeof config !== 'object' || Array.isArray(config)) return out;
  for (const frequency of FREQUENCIES) {
    const list = (config as Record<string, unknown>)[frequency];
    if (!Array.isArray(list)) continue;
    // ONE_TIME durations are days until the single payment, independent of the installment range.
    const [lo, hi] = frequency === 'ONE_TIME' ? [1, 365] : [min, max];
    const values = [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n >= lo && n <= hi))].sort(
      (a, b) => a - b,
    );
    if (values.length) out[frequency] = values;
  }
  return out;
}

function assertProductTerms(data: {
  minAmount: unknown; maxAmount: unknown; minTenureMonths: number; maxTenureMonths: number;
  baseInterestRate: unknown; insuranceRate?: unknown; penaltyRate?: unknown;
}) {
  const min = Number(data.minAmount);
  const max = Number(data.maxAmount);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min || max > 9999999999.99) {
    throw new BadRequestException('Invalid loan amount range');
  }
  if (!Number.isInteger(data.minTenureMonths) || !Number.isInteger(data.maxTenureMonths) || data.minTenureMonths < 1 || data.maxTenureMonths < data.minTenureMonths || data.maxTenureMonths > 365) {
    throw new BadRequestException('Invalid loan tenure range');
  }
  for (const rate of [data.baseInterestRate, data.insuranceRate, data.penaltyRate]) {
    if (rate != null && (!Number.isFinite(Number(rate)) || Number(rate) < 0 || Number(rate) > 999.9999)) {
      throw new BadRequestException('Invalid loan rate');
    }
  }
}

function asDecimal(value: unknown): string {
  if (value == null) {
    return '0';
  }
  return String(value);
}

function parseRules(rules: unknown): Record<string, unknown> {
  if (!rules) {
    return {};
  }
  if (typeof rules === 'string') {
    try {
      const parsed = JSON.parse(rules) as unknown;
      return parseRules(parsed);
    } catch {
      return {};
    }
  }
  if (typeof rules === 'object' && !Array.isArray(rules)) {
    return rules as Record<string, unknown>;
  }
  return {};
}

function tenureOptions(min: number, max: number, rules: Record<string, unknown>): number[] {
  const configured = rules.tenureOptions;
  if (Array.isArray(configured)) {
    return [...new Set(configured.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value >= min && value <= max))].sort(
      (a, b) => a - b,
    );
  }
  const span = max - min;
  const step =
    typeof rules.tenureStepMonths === 'number' && rules.tenureStepMonths > 0
      ? Math.max(1, Math.floor(rules.tenureStepMonths))
      : span > 12
        ? 6
        : 1;
  const options: number[] = [];
  for (let months = min; months <= max; months += step) {
    options.push(months);
  }
  if (options[options.length - 1] !== max) {
    options.push(max);
  }
  return options;
}

function eligibilityRequirements(rules: Record<string, unknown>): string[] {
  const explicit = rules.eligibilityRequirements;
  if (Array.isArray(explicit)) {
    return explicit.map((item) => String(item).trim()).filter(Boolean);
  }
  const lines: string[] = [];
  if (typeof rules.minAge === 'number') {
    lines.push(`Minimum age ${rules.minAge}`);
  }
  if (typeof rules.maxAge === 'number') {
    lines.push(`Maximum age ${rules.maxAge}`);
  }
  if (typeof rules.minIncome === 'number') {
    lines.push(`Minimum monthly income ₹${Number(rules.minIncome).toLocaleString('en-IN')}`);
  }
  if (typeof rules.minCreditScore === 'number') {
    lines.push(`Minimum credit score ${rules.minCreditScore}`);
  }
  if (typeof rules.employment === 'string' && rules.employment.trim()) {
    lines.push(`Employment: ${rules.employment.trim()}`);
  }
  if (Array.isArray(rules.allowedCities) && rules.allowedCities.length > 0) {
    lines.push(`Available in ${rules.allowedCities.map(String).join(', ')}`);
  }
  if (Array.isArray(rules.excludedCities) && rules.excludedCities.length > 0) {
    lines.push(`Not available in ${rules.excludedCities.map(String).join(', ')}`);
  }
  return lines;
}
