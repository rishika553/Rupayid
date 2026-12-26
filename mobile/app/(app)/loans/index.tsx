import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useFundsLimit, useMyTrackedLoans } from '@/hooks/use-customer-data';
import {
  ScreenWrapper,
  Card,
  Button,
  Badge,
  LoadingScreen,
  SectionHeader,
  StatTile,
  EmptyState,
  ErrorState,
} from '@/ui/components';
import { GradientCard } from '@/ui/premium';
import { colors, font } from '@/ui/theme';
import { applicationStatusLabel } from '@/lib/application-stages';
import { formatInr, formatInstallments } from '@/lib/format';
import type { FundsLimit } from '@/types';

const IN_REVIEW = ['ELIGIBILITY_CHECK', 'SUBMITTED', 'UNDER_REVIEW'];
const NOT_APPROVED = [...IN_REVIEW, 'REJECTED', 'CANCELLED', 'WITHDRAWN', 'EXPIRED'];
const KYC_IN_REVIEW = ['SUBMITTED', 'UNDER_REVIEW'];

function variant(status: string) {
  return ['ACTIVE', 'DISBURSED', 'APPROVED', 'CLOSED'].includes(status)
    ? ('success' as const)
    : ['REJECTED', 'DECLINED', 'CANCELLED'].includes(status)
      ? ('danger' as const)
      : ('info' as const);
}

export default function LoansScreen() {
  const router = useRouter();
  const tracked = useMyTrackedLoans();
  const limit = useFundsLimit();
  const refresh = () => {
    void tracked.refetch();
    void limit.refetch();
  };
  if (tracked.isLoading) return <LoadingScreen />;
  const funds = (tracked.data ?? []).filter((l) => l.status !== 'DRAFT');
  const canRequest = limit.data?.canRequestFunds ?? false;
  return (
    <ScreenWrapper onRefresh={refresh} refreshing={tracked.isRefetching || limit.isRefetching}>
      <GradientCard>
        <Text style={s.kicker}>YOUR NEXT CHAPTER</Text>
        <Text style={s.hero}>A little support.{'\n'}More possibilities.</Text>
        {limit.data?.basis === 'NO_REFERRAL_CODE' ? null : (
          <>
            <Text style={s.heroText}>Request funds in a few simple steps.</Text>
            <Button
              title={canRequest ? 'Request for Funds →' : 'Request for Funds'}
              variant="outline"
              onPress={() => canRequest && router.push('/(app)/loans/apply')}
              disabled={!canRequest}
              style={{ marginTop: 18 }}
            />
          </>
        )}
      </GradientCard>
      {limit.data ? <FundsLimitPanel limit={limit.data} /> : null}
      <SectionHeader title="Your funds" />
      {tracked.error ? (
        <ErrorState message="We couldn't load your funds." onRetry={() => void tracked.refetch()} />
      ) : funds.length ? (
        funds.map((loan) => (
          <Card key={loan.id} onPress={() => router.push(`/(app)/loans/${loan.id}`)}>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{loan.loanProduct?.name ?? 'Funds'}</Text>
                <Text style={s.description}>{loan.applicationNumber}</Text>
              </View>
              <Badge text={applicationStatusLabel(loan.status)} variant={variant(loan.status)} />
            </View>
            <View style={s.stats}>
              {NOT_APPROVED.includes(loan.status) ? (
                <StatTile label="Requested" value={formatInr(loan.requestedAmount ?? loan.approvedAmount)} />
              ) : (
                <StatTile label="Outstanding" value={formatInr(loan.outstandingAmount)} />
              )}
              <StatTile label="Repayment" value={formatInstallments(loan.tenureMonths, loan.repaymentFrequency)} />
            </View>
          </Card>
        ))
      ) : (
        <EmptyState
          title="No funds applications yet"
          description={
            limit.data?.basis === 'NO_REFERRAL_CODE'
              ? 'Funds are not available on this account.'
              : 'Once you request funds, your application and its progress will appear here.'
          }
          actionTitle={canRequest ? 'Request funds' : undefined}
          onAction={() => router.push('/(app)/loans/apply')}
        />
      )}
    </ScreenWrapper>
  );
}

function FundsLimitPanel({ limit }: { limit: FundsLimit }) {
  const router = useRouter();
  if (limit.basis === 'NO_REFERRAL_CODE') {
    return (
      <Card>
        <Text style={s.limitKicker}>FUNDS ARE NOT AVAILABLE ON THIS ACCOUNT</Text>
        <Text style={s.limitMeta}>{limit.reason}</Text>
      </Card>
    );
  }
  if (!limit.kycReady) {
    const inReview = KYC_IN_REVIEW.includes(limit.kycStatus || '');
    return (
      <Card>
        <Text style={s.limitKicker}>{inReview ? 'KYC UNDER REVIEW' : 'COMPLETE YOUR KYC'}</Text>
        <Text style={s.limitMeta}>{limit.reason}</Text>
        <Button
          title={inReview ? 'View KYC status' : 'Complete KYC'}
          variant={inReview ? 'outline' : 'primary'}
          onPress={() => router.push(inReview ? '/(app)/kyc/status' : '/(app)/kyc')}
          style={{ marginTop: 12 }}
        />
      </Card>
    );
  }
  const next = limit.nextTier;
  return (
    <Card>
      <Text style={s.limitKicker}>YOUR FUNDS LIMIT</Text>
      <Text style={s.limitAmount}>{formatInr(limit.maxAmount)}</Text>
      <Text style={s.limitMeta}>
        {limit.referralCount} successful referral{limit.referralCount === 1 ? '' : 's'}. A referral counts once your friend’s KYC
        is approved.
      </Text>
      {next ? (
        <Text style={s.limitMeta}>
          Refer {next.referralsNeeded} more friend{next.referralsNeeded === 1 ? '' : 's'} to unlock up to {formatInr(next.maxAmount)}.
        </Text>
      ) : null}
      {!limit.canRequestFunds && limit.reason ? <Text style={s.limitBlocked}>{limit.reason}</Text> : null}
      {limit.maxAmount <= 0 ? (
        <Button title="Invite friends" variant="outline" onPress={() => router.push('/(app)/referral')} style={{ marginTop: 12 }} />
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  kicker: { color: '#D6E8FF', fontSize: 11, letterSpacing: 1, ...font.semibold },
  hero: { color: 'white', fontSize: 27, lineHeight: 33, ...font.bold, marginTop: 10 },
  heroText: { color: '#DFEDFF', fontSize: 13, lineHeight: 20, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  title: { color: colors.textPrimary, fontSize: 16, ...font.semibold },
  description: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, marginTop: 4 },
  stats: { flexDirection: 'row', gap: 16, paddingVertical: 18 },
  limitKicker: { color: colors.textMuted, fontSize: 11, letterSpacing: 0.5, ...font.semibold },
  limitAmount: { color: colors.textPrimary, fontSize: 20, ...font.bold, marginTop: 4 },
  limitMeta: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 6 },
  limitBlocked: { color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 6, padding: 8, marginTop: 10, fontSize: 12 },
});
