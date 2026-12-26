import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useWallet } from '@/hooks/use-customer-data';
import { ScreenWrapper, Card, Badge, Button, LoadingScreen, ErrorState, SectionHeader } from '@/ui/components';
import { GradientCard } from '@/ui/premium';
import { colors, font, spacing } from '@/ui/theme';
import { formatDate, formatInr } from '@/lib/format';

const STATUS_LABEL: Record<string, string> = {
  CREDITED: 'Credited',
  APPROVED: 'Approved',
  ACCRUED: 'Pending',
  ON_HOLD: 'On hold',
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  PAID: 'Paid',
  FAILED: 'Failed',
  REVERSED: 'Reversed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

function statusVariant(status: string): 'success' | 'warning' | 'danger' | 'info' {
  if (['CREDITED', 'APPROVED', 'PAID'].includes(status)) return 'success';
  if (['FAILED', 'REVERSED', 'REJECTED', 'CANCELLED'].includes(status)) return 'danger';
  if (['ACCRUED', 'ON_HOLD', 'PENDING', 'PROCESSING'].includes(status)) return 'warning';
  return 'info';
}

export default function WalletScreen() {
  const router = useRouter();
  const wallet = useWallet();
  if (wallet.isLoading) return <LoadingScreen />;
  if (wallet.error || !wallet.data) {
    return (
      <ScreenWrapper>
        <ErrorState message="We couldn't load your wallet." onRetry={() => void wallet.refetch()} />
      </ScreenWrapper>
    );
  }
  const data = wallet.data;

  return (
    <ScreenWrapper refreshing={wallet.isRefetching} onRefresh={() => void wallet.refetch()}>
      <GradientCard>
        <Text style={s.kicker}>AVAILABLE BALANCE</Text>
        <Text style={s.balance}>{formatInr(data.availableBalance)}</Text>
        <Text style={s.heroNote}>Only rewards and commission that RupayAid has approved and credited are included.</Text>
      </GradientCard>

      <View style={s.row}>
        <Card style={s.tile}>
          <Text style={s.tileLabel}>Pending</Text>
          <Text style={s.tileValue}>{formatInr(data.pendingBalance)}</Text>
          <Text style={s.tileHint}>Not yet approved — not in your balance.</Text>
        </Card>
        <Card style={s.tile}>
          <Text style={s.tileLabel}>Paid to bank</Text>
          <Text style={s.tileValue}>{formatInr(data.paidOut)}</Text>
          <Text style={s.tileHint}>Already transferred.</Text>
        </Card>
      </View>

      <Card>
        <SectionHeader title="Referral rewards" />
        <View style={s.line}>
          <Text style={s.lineLabel}>Credited ({data.referralRewards.creditedCount})</Text>
          <Text style={[s.lineValue, { color: colors.success }]}>{formatInr(data.referralRewards.creditedTotal)}</Text>
        </View>
        <View style={s.line}>
          <Text style={s.lineLabel}>Approved, awaiting credit</Text>
          <Text style={s.lineValue}>
            {data.referralRewards.awaitingCreditCount}
            {data.referralRewards.awaitingCreditEstimate ? ` · ~${formatInr(data.referralRewards.awaitingCreditEstimate)}` : ''}
          </Text>
        </View>
        <Button title="View referrals" variant="ghost" onPress={() => router.push('/(app)/referral')} />
      </Card>

      <Card>
        <SectionHeader title="Bank account" />
        {data.bank ? (
          <>
            <View style={s.line}>
              <Text style={s.lineLabel}>{data.bank.bankName || 'Bank'}</Text>
              <Badge
                text={data.bank.verified ? 'Verified' : data.bank.verificationStatus.replace(/_/g, ' ')}
                variant={data.bank.verified ? 'success' : 'warning'}
              />
            </View>
            <Text style={s.meta}>
              {data.bank.accountHolderName ? `${data.bank.accountHolderName} · ` : ''}A/c ••••{data.bank.accountLastFour}
              {data.bank.ifsc ? ` · ${data.bank.ifsc}` : ''}
            </Text>
            <Text style={s.meta}>Payouts go to this account. It is verified with your KYC.</Text>
          </>
        ) : (
          <>
            <Text style={s.meta}>Add your bank account in KYC to receive payouts.</Text>
            <Button title="Complete KYC" variant="outline" onPress={() => router.push('/(app)/kyc')} />
          </>
        )}
      </Card>

      <Card>
        <SectionHeader title="Withdrawals" />
        <Text style={s.meta}>
          Approved commission is paid to your verified bank account by RupayAid. Payouts appear below as “Paid to your bank
          account”.
        </Text>
      </Card>

      <SectionHeader title="Transaction history" />
      {data.transactions.length === 0 ? (
        <Card>
          <Text style={s.meta}>No wallet transactions yet. Rewards appear here once a referral succeeds.</Text>
        </Card>
      ) : (
        data.transactions.map((tx) => (
          <Card key={tx.id}>
            <View style={s.line}>
              <View style={{ flex: 1 }}>
                <Text style={s.txLabel}>{tx.label}</Text>
                <Text style={s.meta}>{tx.date ? formatDate(tx.date) : '—'}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[s.txAmount, { color: tx.direction === 'OUT' ? colors.textPrimary : colors.success }]}>
                  {tx.direction === 'OUT' ? '−' : '+'}
                  {formatInr(tx.amount)}
                </Text>
                <Badge text={STATUS_LABEL[tx.status] ?? tx.status} variant={statusVariant(tx.status)} />
              </View>
            </View>
          </Card>
        ))
      )}
      <Button title="Commission details" variant="ghost" onPress={() => router.push('/(app)/earnings')} />
    </ScreenWrapper>
  );
}

const s = StyleSheet.create({
  kicker: { color: '#DFEDFF', fontSize: 11, letterSpacing: 0.8, ...font.semibold },
  balance: { color: 'white', fontSize: 32, ...font.bold, marginTop: 6 },
  heroNote: { color: '#DFEDFF', fontSize: 12, lineHeight: 17, marginTop: 8 },
  row: { flexDirection: 'row', gap: spacing.md },
  tile: { flex: 1 },
  tileLabel: { fontSize: 12, color: colors.textSecondary },
  tileValue: { fontSize: 18, color: colors.textPrimary, ...font.bold, marginTop: 4 },
  tileHint: { fontSize: 11, color: colors.textMuted, marginTop: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, gap: 8 },
  lineLabel: { fontSize: 13, color: colors.textSecondary, flex: 1 },
  lineValue: { fontSize: 15, color: colors.textPrimary, ...font.bold },
  meta: { fontSize: 12, color: colors.textSecondary, lineHeight: 18, marginTop: 4 },
  txLabel: { fontSize: 14, color: colors.textPrimary, ...font.semibold },
  txAmount: { fontSize: 15, ...font.bold },
});
