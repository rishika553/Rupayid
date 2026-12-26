import type { KycDetails } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { hasEncryptionKey } from '../../common/crypto/field-encryption';
import { lastFour, readAccountNumber } from '../kyc/kyc-sensitive';

export const BANK_VERIFICATION_METHODS = ['PENNY_DROP', 'CANCELLED_CHEQUE', 'PASSBOOK', 'BANK_STATEMENT'] as const;

/** Statuses that mean money is on its way or has arrived, so another payout must not start. */
export const LIVE_PAYOUT_STATUSES = ['PENDING', 'PROCESSING', 'SCHEDULED', 'ON_HOLD', 'SUCCESS'] as const;

type Reader = Pick<PrismaService, 'kycApplication'>;

/** Bank details come only from the customer's approved KYC, never from what an admin types. */
export async function approvedBankDetails(prisma: Reader, userId: string): Promise<KycDetails | null> {
  const kyc = await prisma.kycApplication.findFirst({
    where: { userId, status: 'APPROVED' },
    orderBy: { createdAt: 'desc' },
    include: { details: true },
  });
  return kyc?.details ?? null;
}

/** Why this account cannot be paid yet, or null when it can. */
export function beneficiaryBlockReason(details: KycDetails | null): string | null {
  if (!details) return "The customer's KYC is not approved.";
  if (!details.accountHolderName || !details.ifsc || !details.bankName || !details.accountLastFour) {
    return 'The approved KYC has no complete bank details.';
  }
  if (!details.accountNumberEncrypted && details.accountLastFour.length <= 4) {
    return 'Only the last 4 digits of this account are on record. Ask the customer to submit their bank details again.';
  }
  if (!hasEncryptionKey()) return 'KYC_ENCRYPTION_KEY is not set on the server, so the account number cannot be read.';
  if (!details.bankVerifiedAt) return 'The bank account is not verified yet.';
  return null;
}

export function maskedBeneficiary(details: KycDetails | null) {
  if (!details) return null;
  return {
    accountHolderName: details.accountHolderName,
    bankName: details.bankName,
    ifsc: details.ifsc,
    accountType: details.accountType,
    accountLastFour: lastFour(details.accountLastFour),
    verification: details.bankVerifiedAt
      ? {
          verifiedAt: details.bankVerifiedAt,
          method: details.bankVerificationMethod,
          reference: details.bankVerificationReference,
        }
      : null,
  };
}

export { readAccountNumber };
