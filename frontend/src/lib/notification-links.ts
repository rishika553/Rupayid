/** Customer portal page a notification should open; null keeps the user on the list. */
export function notificationHref(type: string, referenceId?: string | null): string | null {
  const t = type.toUpperCase();
  if (t.startsWith('KYC')) return '/kyc/status';
  if (t.startsWith('LOAN')) return referenceId ? `/loans/${referenceId}` : '/loans';
  if (t === 'DISBURSEMENT') return '/loans';
  if (/REPAYMENT|PAYMENT_FAILED/.test(t)) return '/repayments';
  if (t.startsWith('REFERRAL')) return '/referral';
  if (t === 'COMMISSION_PAID') return '/earnings';
  return null;
}
