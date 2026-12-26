import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useLoan } from '@/hooks/use-customer-data';
import { applicationStatusLabel } from '@/lib/application-stages';
import { formatDate, formatInr } from '@/lib/format';
import { Button, Card, ErrorState, LoadingScreen, ScreenWrapper } from '@/ui/components';
import { colors, font } from '@/ui/theme';

export default function ApplicationSubmittedScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data: loan, isLoading, error, refetch, isRefetching } = useLoan(id!);

  if (isLoading) return <LoadingScreen />;
  if (error || !loan) {
    return (
      <ScreenWrapper>
        <ErrorState message="This application could not be loaded." onRetry={() => void refetch()} />
      </ScreenWrapper>
    );
  }

  const submitted = loan.status !== 'DRAFT';
  const rows = [
    ['Application ID', loan.applicationNumber],
    ['Requested amount', formatInr(loan.requestedAmount)],
    ['Submitted on', submitted ? formatDate(loan.applicationDate) : 'Not submitted'],
    ['Status', submitted ? applicationStatusLabel(loan.status) : 'Draft'],
  ];
  return (
    <ScreenWrapper refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Card>
        <View style={s.head}>
          {submitted ? <Ionicons name="checkmark-circle" size={64} color={colors.success} /> : null}
          <Text accessibilityRole="header" style={s.title}>
            {submitted ? 'Application Submitted Successfully' : 'Application not submitted'}
          </Text>
          <Text style={s.body}>
            {submitted
              ? 'Your funds application has been submitted successfully.'
              : 'This application is still a draft. Finish and submit it to start the review.'}
          </Text>
        </View>
        {rows.map(([label, value]) => (
          <View key={label} style={s.row}>
            <Text style={s.label}>{label}</Text>
            <Text selectable style={s.value}>{value}</Text>
          </View>
        ))}
        <Button
          title={submitted ? 'Track application' : 'Finish application'}
          onPress={() => (submitted ? router.replace(`/(app)/loans/${loan.id}`) : router.replace('/(app)/loans/apply'))}
          style={{ marginTop: 20 }}
        />
        <Button title="Back to home" variant="outline" onPress={() => router.replace('/(app)/dashboard')} style={{ marginTop: 10 }} />
      </Card>
    </ScreenWrapper>
  );
}

const s = StyleSheet.create({
  head: { alignItems: 'center', paddingVertical: 12, gap: 8, marginBottom: 8 },
  title: { fontSize: 20, color: colors.textPrimary, ...font.bold, textAlign: 'center' },
  body: { fontSize: 14, color: colors.textSecondary, lineHeight: 20, textAlign: 'center' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
  },
  label: { fontSize: 13, color: colors.textSecondary },
  value: { fontSize: 14, color: colors.textPrimary, ...font.semibold, flexShrink: 1, textAlign: 'right' },
});
