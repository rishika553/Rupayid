import Link from 'next/link';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rupayaid/ui';
import { formatInr } from '@/lib/format';
import type { FundsLimit } from '@/lib/types';

const KYC_IN_REVIEW = ['SUBMITTED', 'UNDER_REVIEW'];

/** Funds limit from successful referrals, or the reason the customer cannot request funds yet. */
export function FundsLimitCard({ limit }: { limit: FundsLimit }) {
  if (limit.basis === 'NO_REFERRAL_CODE') {
    return (
      <Card className="mb-4 border-amber-200 bg-amber-50/60">
        <CardHeader>
          <CardTitle className="text-lg">Funds are not available on this account</CardTitle>
          <CardDescription className="text-amber-900">{limit.reason}</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  if (!limit.kycReady) {
    const inReview = KYC_IN_REVIEW.includes(limit.kycStatus || '');
    return (
      <Card className="mb-4 border-amber-200 bg-amber-50/60">
        <CardHeader>
          <CardTitle className="text-lg">{inReview ? 'KYC under review' : 'Complete your KYC'}</CardTitle>
          <CardDescription className="text-amber-900">{limit.reason}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild size="sm" variant={inReview ? 'outline' : 'default'}>
            <Link href={inReview ? '/kyc/status' : '/kyc'}>{inReview ? 'View KYC status' : 'Complete KYC'}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const next = limit.nextTier;
  return (
    <Card className="mb-4">
      <CardHeader>
        <CardDescription>Your funds limit</CardDescription>
        <CardTitle className="text-2xl">{formatInr(limit.maxAmount)}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="text-muted-foreground">
          {limit.referralCount} successful referral{limit.referralCount === 1 ? '' : 's'}. A referral counts once your friend’s KYC is
          approved.
        </p>
        {next ? (
          <p>
            Refer {next.referralsNeeded} more friend{next.referralsNeeded === 1 ? '' : 's'} to unlock up to{' '}
            <span className="font-semibold">{formatInr(next.maxAmount)}</span>.
          </p>
        ) : null}
        {!limit.canRequestFunds && limit.reason ? (
          <p className="rounded-md bg-amber-50 p-3 text-amber-900">{limit.reason}</p>
        ) : null}
        {limit.maxAmount <= 0 ? (
          <Button asChild size="sm" variant="outline">
            <Link href="/referral">Invite friends</Link>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
