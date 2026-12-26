import { View, Text, StyleSheet } from 'react-native';
import { colors, font, radius, spacing } from '@/ui/theme';
import { formatInr } from '@/lib/format';
import type { LoanApplication, LoanProduct } from '@/types';

interface Props {
  product?: LoanProduct | null;
  application?: LoanApplication | null;
  amount?: number;
  tenureMonths?: number;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

export function LoanCostSummary({ product: _product, application, amount, tenureMonths }: Props) {
  const breakdown = application?.costBreakdown;
  const amt = breakdown?.amount ?? application?.amountRequested ?? amount;
  const tenure = breakdown?.tenureMonths ?? application?.tenureMonths ?? tenureMonths;

  return (
    <View style={styles.card}>
      <Row label="Funds amount" value={formatInr(amt)} />
      <Row label="Tenure" value={`${tenure ?? '—'} months`} />
      <Row
        label="Interest amount"
        value={breakdown?.estimatedInterest ? formatInr(breakdown.estimatedInterest) : 'Set at approval'}
      />
      <Row
        label="Total payable"
        value={breakdown?.totalPayable ? formatInr(breakdown.totalPayable) : '—'}
      />
      <Text style={styles.footnote}>
        Final interest and total are set by RupayAid when your application is approved.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: 2,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  label: { fontSize: 13, color: colors.textSecondary },
  value: { fontSize: 13, color: colors.textPrimary, ...font.medium },
  footnote: { fontSize: 11, color: colors.textMuted, marginTop: 8, lineHeight: 15 },
});
