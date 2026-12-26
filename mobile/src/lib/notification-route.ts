/** Where a notification should open. Unknown types stay on the notifications screen. */
export function notificationRoute(type: string, referenceId?: string | null): string | null {
  const t = type.toUpperCase();
  if (t.startsWith('KYC')) return '/(app)/kyc';
  if (t.startsWith('LOAN')) return referenceId ? `/(app)/loans/${referenceId}` : '/(app)/loans';
  if (t === 'DISBURSEMENT') return '/(app)/loans';
  if (/REPAYMENT|PAYMENT_FAILED/.test(t)) return '/(app)/repayments';
  if (t.startsWith('REFERRAL')) return '/(app)/referral';
  if (t === 'COMMISSION_PAID') return '/(app)/wallet';
  return null;
}
