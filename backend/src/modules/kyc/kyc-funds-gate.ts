import type { PrismaService } from '../prisma/prisma.service';

/** Shown wherever a customer without approved KYC tries to request funds. */
export const KYC_REQUIRED_FOR_FUNDS_MESSAGE =
  'Please complete your KYC first. Once submitted, our team will review your details. You can apply for funds after successful verification.';

/** Latest KYC status, and whether funds can be requested (honours the kyc.required_for_loan setting). */
export async function kycFundsGate(
  prisma: PrismaService,
  userId: string,
): Promise<{ kycStatus: string | null; kycReady: boolean }> {
  const [setting, kyc] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: 'kyc.required_for_loan' } }).catch(() => null),
    prisma.kycApplication.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    }),
  ]);
  const required = setting?.value !== false && setting?.value !== 'false';
  const kycStatus = kyc?.status ? String(kyc.status) : null;
  return { kycStatus, kycReady: !required || kycStatus === 'APPROVED' };
}
