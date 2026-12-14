import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useCommissionLedger, useCommissionSummary } from '@/hooks/use-customer-data';
import { ScreenWrapper, Card, Badge, LoadingScreen } from '@/ui/components';
import { colors, font, spacing } from '@/ui/theme';

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'danger' | 'info'> = {
  PAID: 'success',
  APPROVED: 'success',
  ACCRUED: 'warning',
  ON_HOLD: 'warning',
  REVERSED: 'danger',
  FAILED: 'danger',
};

export default function EarningsScreen() {
  const summary = useCommissionSummary();
  const ledger = useCommissionLedger();

  if (summary.isLoading) return <LoadingScreen />;

  return (
    <ScreenWrapper>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>My earnings</Text>
        <Text style={s.subtitle}>
          Commission from interest paid by customers you referred.
        </Text>

        {summary.data && (
          <>
            <Card style={s.summaryCard}>
              <Text style={s.cardLabel}>Paid to you</Text>
              <Text style={s.cardAmount}>₹{summary.data.totals.paid}</Text>
              <Text style={s.cardSub}>{summary.data.counts.paid} payouts</Text>
            </Card>

            <View style={s.row}>
              <StatBlock label="Approved" amount={summary.data.totals.approved} count={summary.data.counts.approved} />
              <StatBlock label="Accrued" amount={summary.data.totals.accrued} count={summary.data.counts.accrued} />
            </View>

            <Card style={s.tierCard}>
              <Text style={s.cardLabel}>Your tier</Text>
              <Text style={s.tierLabel}>{summary.data.tier.label}</Text>
              <Text style={s.cardSub}>
                {summary.data.qualifyingReferrals} qualifying referral
                {summary.data.qualifyingReferrals === 1 ? '' : 's'}
              </Text>
              {summary.data.currentSlab && (
                <Text style={s.rateText}>
                  You earn {(summary.data.currentSlab.percentBps / 100).toFixed(2)}% of each EMI&apos;s interest.
                </Text>
              )}
              {summary.data.nextSlab && (
                <Text style={s.nextText}>
                  Refer {summary.data.nextSlab.referralsToUnlock} more to unlock{' '}
                  {(summary.data.nextSlab.percentBps / 100).toFixed(2)}%.
                </Text>
              )}
            </Card>
          </>
        )}

        <Text style={s.sectionHeader}>Earnings history</Text>
        {ledger.isLoading && <Text style={s.sub}>Loading…</Text>}
        {ledger.data && ledger.data.rows.length === 0 && (
          <Text style={s.sub}>No earnings yet. You&apos;ll see entries here when a referred customer pays an EMI.</Text>
        )}
        {ledger.data?.rows.map((row) => (
          <Card key={row.id} style={s.rowCard}>
            <View style={s.rowTop}>
              <Text style={s.rowDate}>{new Date(row.transactionDate).toLocaleDateString()}</Text>
              <Badge text={row.payoutStatus} variant={STATUS_VARIANT[row.payoutStatus] ?? 'info'} />
            </View>
            <Text style={s.rowReferee}>{row.refereeMasked ?? 'Referred customer'}</Text>
            <View style={s.rowBottom}>
              <Text style={s.rowSub}>
                {row.percentApplied}% of ₹{row.interestInThisEvent}
              </Text>
              <Text style={s.rowAmount}>₹{row.commissionEarned}</Text>
            </View>
          </Card>
        ))}
      </ScrollView>
    </ScreenWrapper>
  );
}

function StatBlock({ label, amount, count }: { label: string; amount: string; count: number }) {
  return (
    <Card style={s.statCard}>
      <Text style={s.cardLabel}>{label}</Text>
      <Text style={s.statAmount}>₹{amount}</Text>
      <Text style={s.cardSub}>{count} entries</Text>
    </Card>
  );
}

const s = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 26, color: colors.textPrimary, ...font.bold },
  subtitle: { fontSize: 14, color: colors.textSecondary, marginBottom: spacing.sm },
  summaryCard: { padding: spacing.lg, gap: 4 },
  cardLabel: { fontSize: 11, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 1 },
  cardAmount: { fontSize: 28, color: colors.textPrimary, ...font.bold },
  cardSub: { fontSize: 13, color: colors.textSecondary },
  row: { flexDirection: 'row', gap: spacing.md },
  statCard: { flex: 1, padding: spacing.md, gap: 4 },
  statAmount: { fontSize: 20, color: colors.textPrimary, ...font.bold },
  tierCard: { padding: spacing.lg, gap: 4 },
  tierLabel: { fontSize: 18, color: colors.textPrimary, ...font.semibold },
  rateText: { fontSize: 13, color: colors.textPrimary, marginTop: 4 },
  nextText: { fontSize: 13, color: colors.primary, marginTop: 4 },
  sectionHeader: { fontSize: 18, color: colors.textPrimary, ...font.semibold, marginTop: spacing.md },
  sub: { fontSize: 13, color: colors.textSecondary },
  rowCard: { padding: spacing.md, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowDate: { fontSize: 12, color: colors.textSecondary },
  rowReferee: { fontSize: 15, color: colors.textPrimary },
  rowBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowSub: { fontSize: 13, color: colors.textSecondary },
  rowAmount: { fontSize: 16, color: colors.textPrimary, ...font.bold },
});
