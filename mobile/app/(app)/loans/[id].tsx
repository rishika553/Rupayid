import { View, Text, StyleSheet, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  useAcceptRevisedTerms,
  useLoan,
  useLoanRepaymentPreview,
  useLoanRepaymentSchedule,
} from '@/hooks/use-customer-data';
import { ScreenWrapper, Card, Badge, Button, LoadingScreen, SectionHeader } from '@/ui/components';
import { colors, font } from '@/ui/theme';
import { ApplicationTracker } from '@/components/application-tracker';
import { applicationStatusLabel } from '@/lib/application-stages';
import { formatInr, formatInstallments } from '@/lib/format';

const IN_REVIEW = ['DRAFT', 'ELIGIBILITY_CHECK', 'SUBMITTED', 'UNDER_REVIEW'];
const NOT_APPROVED = [...IN_REVIEW, 'REJECTED', 'CANCELLED', 'WITHDRAWN', 'EXPIRED'];

export default function LoanDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data: loan, isLoading } = useLoan(id!);
  const { data: schedule } = useLoanRepaymentSchedule(loan?.id);
  const { data: preview, isLoading: previewLoading } = useLoanRepaymentPreview(loan?.id);
  const acceptTerms = useAcceptRevisedTerms();
  const previewReady = preview && preview.ready;
  const needsAcceptance = Boolean(previewReady && preview.requiresAcceptance);

  const onAccept = async () => {
    if (!loan?.id) return;
    try {
      await acceptTerms.mutateAsync(loan.id);
      Alert.alert('Terms accepted', 'Your funds are approved and awaiting disbursement.');
    } catch (err) {
      Alert.alert('Could not accept terms', err instanceof Error ? err.message : 'Please try again.');
    }
  };

  if (isLoading) return <LoadingScreen />;
  if (!loan)
    return (
      <ScreenWrapper>
        <Card>
          <Text style={s.body}>Funds not found.</Text>
        </Card>
      </ScreenWrapper>
    );

  // Until RupayAid approves and sets the interest, show only what the customer submitted.
  if (!previewReady && !previewLoading && NOT_APPROVED.includes(loan.status)) {
    const inReview = IN_REVIEW.includes(loan.status);
    const rejection = [...(loan.timeline ?? [])].reverse().find((e) => e.toState === 'REJECTED' && e.reason);
    return (
      <ScreenWrapper>
        <Card>
          <View style={s.row}>
            <Text style={s.appNum}>{loan.applicationNumber}</Text>
            <Badge
              text={applicationStatusLabel(loan.status)}
              variant={inReview ? 'info' : 'danger'}
            />
          </View>
          <Text style={s.productName}>Your funds request</Text>
          <View style={s.grid}>
            <View style={s.gridItem}>
              <Text style={s.label}>Amount requested</Text>
              <Text style={s.value}>{formatInr(loan.requestedAmount ?? loan.approvedAmount)}</Text>
            </View>
            <View style={s.gridItem}>
              <Text style={s.label}>Repayment requested</Text>
              <Text style={s.value}>{formatInstallments(loan.tenureMonths, loan.repaymentFrequency)}</Text>
            </View>
            <View style={s.gridItem}>
              <Text style={s.label}>Submitted on</Text>
              <Text style={s.value}>{loan.applicationDate.slice(0, 10)}</Text>
            </View>
          </View>
          <Text style={[s.meta, { marginTop: 12 }]}>
            {inReview
              ? 'Our team is reviewing your request. Once approved, you will see the approved amount, interest and total repayment here.'
              : rejection
                ? `Reason: ${rejection.reason}`
                : 'This request is closed.'}
          </Text>
        </Card>
        {loan.status === 'DRAFT' ? null : (
          <Card>
            <Text style={s.sectionTitle}>Application progress</Text>
            <ApplicationTracker status={loan.status} />
          </Card>
        )}
      </ScreenWrapper>
    );
  }

  const statusVariant = ['ACTIVE', 'DISBURSED', 'APPROVED'].includes(loan.status)
    ? ('success' as const)
    : ['REJECTED', 'DECLINED', 'CLOSED'].includes(loan.status)
      ? ('danger' as const)
      : ('info' as const);

  return (
    <ScreenWrapper>
      <Card>
        <View style={s.row}>
          <Text style={s.appNum}>{loan.applicationNumber}</Text>
          <Badge text={applicationStatusLabel(loan.status)} variant={statusVariant} />
        </View>
        <Text style={s.productName}>{loan.loanProduct?.name ?? 'Funds'}</Text>

        <View style={s.grid}>
          <View style={s.gridItem}>
            <Text style={s.label}>Approved</Text>
            <Text style={s.value}>₹{loan.approvedAmount}</Text>
          </View>
          <View style={s.gridItem}>
            <Text style={s.label}>Paid so far</Text>
            <Text style={s.value}>{formatInr(schedule?.totals.amountPaid ?? '0')}</Text>
          </View>
          <View style={s.gridItem}>
            <Text style={s.label}>Remaining balance</Text>
            <Text style={s.value}>₹{loan.outstandingAmount}</Text>
          </View>
          <View style={s.gridItem}>
            <Text style={s.label}>Tenure</Text>
            <Text style={s.value}>{formatInstallments(loan.tenureMonths, loan.repaymentFrequency)}</Text>
          </View>
        </View>

        {loan.disbursementDate && (
          <Text style={s.meta}>Money sent to your bank: {loan.disbursementDate.slice(0, 10)}</Text>
        )}
      </Card>

      <Card>
        <Text style={s.sectionTitle}>Application progress</Text>
        <ApplicationTracker status={loan.status} />
      </Card>

      {loan.nextRepayment && (
        <Card>
          <Text style={s.sectionTitle}>Next Repayment</Text>
          <Text style={s.bigAmount}>₹{loan.nextRepayment.amount}</Text>
          <Text style={s.meta}>Due: {loan.nextRepayment.dueDate.slice(0, 10)}</Text>
          <Badge
            text={loan.nextRepayment.status.replace(/_/g, ' ')}
            variant={loan.nextRepayment.status === 'OVERDUE' ? 'danger' : 'info'}
          />
          <Button
            title="Pay EMI"
            onPress={() => router.push('/(app)/repayments')}
            style={{ marginTop: 12 }}
          />
        </Card>
      )}

      {previewReady && (
        <Card>
          <Text style={s.sectionTitle}>
            {needsAcceptance ? 'Revised terms – please review' : 'Repayment terms'}
          </Text>
          <Row label="Principal" value={`₹${preview.principal}`} />
          <Row label="Interest" value={`₹${preview.interestAmount}`} />
          <Row label="Total payable" value={`₹${preview.totalPayable}`} bold />
          <Row
            label={
              preview.frequency === 'ONE_TIME'
                ? 'One payment (funds + interest)'
                : `EMI × ${preview.installmentCount} (${preview.frequency.toLowerCase()})`
            }
            value={`₹${preview.installmentAmount}`}
          />
          {needsAcceptance && (
            <Button
              title={acceptTerms.isPending ? 'Accepting…' : 'Accept these terms'}
              onPress={onAccept}
              disabled={acceptTerms.isPending}
              style={{ marginTop: 12 }}
            />
          )}
        </Card>
      )}

      {schedule && schedule.installments.length > 0 && (
        <>
          <SectionHeader title="Repayment Schedule" />
          {schedule.installments.map((inst) => (
            <Card key={inst.installmentNumber}>
              <View style={s.row}>
                <Text style={s.instNum}>#{inst.installmentNumber}</Text>
                <Badge
                  text={inst.status}
                  variant={
                    inst.status === 'PAID'
                      ? 'success'
                      : inst.status === 'OVERDUE'
                        ? 'danger'
                        : 'neutral'
                  }
                />
              </View>
              <View style={s.row}>
                <Text style={s.instAmount}>₹{inst.totalDue}</Text>
                <Text style={s.meta}>{inst.dueDate.slice(0, 10)}</Text>
              </View>
            </Card>
          ))}
        </>
      )}

      <SectionHeader
        title="Payment history"
        action={{ label: 'All payments →', onPress: () => router.push('/(app)/payments') }}
      />
      <Card>
        {(loan.paymentHistory ?? []).length === 0 ? (
          <Text style={s.meta}>No payments yet. Use Pay EMI to pay an installment yourself — nothing is debited automatically.</Text>
        ) : (
          loan.paymentHistory!.map((row) => (
            <View key={row.id} style={s.row}>
              <View>
                <Text style={s.instAmount}>{formatInr(row.amount)}</Text>
                <Text style={s.meta}>{row.paidAt ? row.paidAt.slice(0, 10) : '—'} · {row.method}</Text>
              </View>
              <Badge
                text={row.status.replace(/_/g, ' ')}
                variant={['CAPTURED', 'SUCCESS', 'COMPLETED'].includes(row.status) ? 'success' : ['FAILED', 'REFUNDED'].includes(row.status) ? 'danger' : 'info'}
              />
            </View>
          ))
        )}
      </Card>

      {loan.timeline && loan.timeline.length > 0 && (
        <>
          <SectionHeader title="Timeline" />
          {loan.timeline.map((event, i) => (
            <View key={i} style={s.timelineItem}>
              <View style={s.timelineDot} />
              <View>
                <Text style={s.timelineText}>
                  {event.fromState} → {event.toState}
                </Text>
                <Text style={s.meta}>{event.createdAt.slice(0, 10)}</Text>
              </View>
            </View>
          ))}
        </>
      )}
    </ScreenWrapper>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={s.breakdownRow}>
      <Text style={s.breakdownLabel}>{label}</Text>
      <Text style={[s.breakdownValue, bold && font.bold]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  appNum: { fontSize: 12, color: colors.textMuted, ...font.medium },
  productName: { fontSize: 16, color: colors.textPrimary, ...font.bold, marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  gridItem: { minWidth: '40%' },
  label: { fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', ...font.medium },
  value: { fontSize: 15, color: colors.textPrimary, ...font.semibold, marginTop: 2 },
  bigAmount: { fontSize: 22, color: colors.textPrimary, ...font.bold, marginBottom: 4 },
  meta: { fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  body: { fontSize: 14, color: colors.textSecondary },
  sectionTitle: {
    fontSize: 14,
    color: colors.textSecondary,
    ...font.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  instNum: { fontSize: 13, color: colors.textSecondary, ...font.medium },
  instAmount: { fontSize: 15, color: colors.textPrimary, ...font.semibold },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  breakdownLabel: { fontSize: 13, color: colors.textSecondary },
  breakdownValue: { fontSize: 13, color: colors.textPrimary, ...font.semibold },
  timelineItem: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12, gap: 10 },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
    marginTop: 5,
  },
  timelineText: { fontSize: 13, color: colors.textPrimary, ...font.medium },
});
