export function formatInr(value: unknown): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    return '₹0';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatPercent(value: unknown): string {
  const rate = Number(value);
  if (!Number.isFinite(rate)) {
    return '—';
  }
  const percent = rate <= 1 ? rate * 100 : rate;
  return `${percent.toFixed(2)}% p.a.`;
}

/**
 * Formats an installment count using the admin-set repayment frequency.
 * Defaults to "months" so existing callers that pass only the count keep their
 * previous output.
 */
export function formatInstallments(count: unknown, frequency?: 'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME' | null): string {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) {
    return '—';
  }
  if (frequency === 'ONE_TIME') return `one payment after ${n} day${n === 1 ? '' : 's'}`;
  const unit = frequency === 'WEEKLY' ? 'week' : frequency === 'DAILY' ? 'day' : 'month';
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function formatFeeRate(value: unknown): string {
  const rate = Number(value);
  if (!Number.isFinite(rate)) {
    return '—';
  }
  const percent = rate <= 1 ? rate * 100 : rate;
  return `${percent.toFixed(2)}%`;
}

export function formatDate(value: unknown): string {
  if (!value) {
    return '—';
  }
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(value: unknown): string {
  if (!value) return '—';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function productInterestRate(product: {
  interest?: { annualRate?: number | string };
  baseInterestRate?: number | string;
}): number | string {
  return product.interest?.annualRate ?? product.baseInterestRate ?? 0;
}

export function statusLabel(status: string | undefined): string {
  if (!status) {
    return 'Unknown';
  }
  return status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
