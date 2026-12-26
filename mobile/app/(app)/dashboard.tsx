import { View, Text, StyleSheet, Share, Alert, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useCustomerDashboard, useFundsLimit, useReferralMilestones } from '@/hooks/use-customer-data';
import {
  ScreenWrapper,
  Card,
  Badge,
  Button,
  LoadingScreen,
  SectionHeader,
  StatTile,
  ErrorState,
} from '@/ui/components';
import {
  GradientCard,
  QuickActionCard,
  LoanIllustration,
  ReferralIllustration,
  IconTile,
} from '@/ui/premium';
import { colors, font, spacing } from '@/ui/theme';
import { ApplicationTracker } from '@/components/application-tracker';
import { applicationStatusLabel } from '@/lib/application-stages';
import { formatInr, formatDate } from '@/lib/format';
import { kycStatusLabel } from '@/lib/kyc';
import { referralInviteMessage } from '@/lib/referral-link';
import { successConditionsText } from '@/lib/referral-conditions';

export default function DashboardScreen() {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const inline = width >= 350 && fontScale <= 1.2;
  const { data, isLoading, error, refetch, isRefetching } = useCustomerDashboard();
  const milestones = useReferralMilestones();
  const limit = useFundsLimit().data;
  const noReferralCode = limit?.basis === 'NO_REFERRAL_CODE';
  if (isLoading) return <LoadingScreen />;
  if (error || !data)
    return (
      <ScreenWrapper>
        <ErrorState
          message="We couldn't load your dashboard. Check your connection and try again."
          onRetry={() => void refetch()}
        />
      </ScreenWrapper>
    );
  const application = data.loan.currentApplication;
  const activeLoan = data.loan.activeLoan;
  const status = application?.status ?? activeLoan?.status;
  const share = async () => {
    if (!data.referral.code) {
      router.push('/(app)/referral');
      return;
    }
    try {
      await Share.share({
        message: referralInviteMessage(data.referral.code),
      });
    } catch {
      Alert.alert('Unable to share', 'Please try again from the referrals page.');
    }
  };
  const kycStarted = !['NOT_STARTED', 'DRAFT'].includes(data.kyc.status);
  return (
    <ScreenWrapper refreshing={isRefetching} onRefresh={() => void refetch()}>
      <GradientCard tone="soft" style={{ padding: 14 }}>
        <View style={s.row}>
          <IconTile name="shield-checkmark" size={31} success={data.kyc.status === 'APPROVED'} />
          <View style={s.flex}>
            <Text style={s.kycTitle}>KYC Verification</Text>
            <Text style={s.small}>
              {kycStarted
                ? `Status: ${kycStatusLabel(data.kyc.status)}`
                : 'Complete your KYC to request funds and get the money in your bank faster.'}
            </Text>
            {!inline && (
              <Button
                compact
                title={kycStarted ? 'View KYC →' : 'Start KYC →'}
                onPress={() => router.push('/(app)/kyc')}
                style={s.smallButton}
              />
            )}
          </View>
          {inline && (
            <Button
              compact
              title={kycStarted ? 'View KYC →' : 'Start KYC →'}
              onPress={() => router.push('/(app)/kyc')}
              style={s.smallButton}
            />
          )}
        </View>
      </GradientCard>
      <GradientCard>
        <View style={s.row}>
          <View style={s.flex}>
            <View style={s.pill}>
              <Text style={s.pillText}>ϟ Quick & Easy</Text>
            </View>
            <Text style={s.heroTitle}>Request for Funds</Text>
            <Text style={s.heroDesc}>
              {noReferralCode ? 'Not available on this account.' : 'Get instant access to flexible funds, anytime.'}
            </Text>
            {noReferralCode ? null : (
              <Button
                compact
                title="Request now →"
                variant="outline"
                onPress={() => router.push('/(app)/loans/apply')}
                style={s.whiteButton}
              />
            )}
          </View>
          <LoanIllustration />
        </View>
      </GradientCard>
      {limit ? (
        <Card>
          <View style={s.row}>
            <IconTile name="wallet" success={limit.maxAmount > 0} />
            <View style={s.flex}>
              <Text style={s.limitTitle}>
                {noReferralCode
                  ? 'Funds are not available on this account'
                  : `Your eligible funds limit: ${formatInr(limit.maxAmount)}`}
              </Text>
              <Text style={s.small}>
                {noReferralCode
                  ? limit.reason
                  : limit.nextTier
                    ? `Unlock ${formatInr(limit.nextTier.maxAmount - limit.maxAmount)} more with ${limit.nextTier.referralsNeeded} more successful referral${limit.nextTier.referralsNeeded === 1 ? '' : 's'}.`
                    : 'You have unlocked the highest limit.'}
              </Text>
            </View>
          </View>
        </Card>
      ) : null}
      <SectionHeader
        title="Quick Actions"
        action={{ label: 'View All →', onPress: () => router.push('/(app)/profile') }}
      />
      <View style={s.actions}>
        {noReferralCode ? null : (
          <QuickActionCard
            label="Apply"
            icon="create"
            onPress={() => router.push('/(app)/loans/apply')}
          />
        )}
        <QuickActionCard
          label="Pay EMI"
          icon="wallet"
          onPress={() => router.push('/(app)/repayments')}
        />
        <QuickActionCard
          label="KYC"
          icon="shield-checkmark"
          onPress={() => router.push('/(app)/kyc')}
        />
      </View>
      <GradientCard tone="referral" style={{ paddingBottom: 0 }}>
        <View style={s.row}>
          <View style={[s.flex, { paddingBottom: 16 }]}>
            <Text style={s.eyebrow}>REFER A FRIEND</Text>
            <Text style={s.referralTitle}>Refer a Friend</Text>
            <Text style={s.description}>
              Know someone who could use RupayAid? Refer them with their permission.
            </Text>
            <Button
              compact
              title={data.referral.code ? 'Share Now →' : 'View Referrals →'}
              variant="outline"
              onPress={() => void share()}
              style={s.whiteButton}
            />
            <Button title="Submit or track referrals" variant="ghost" compact
              onPress={() => router.push('/(app)/referral')} />
          </View>
          <ReferralIllustration />
        </View>
        {data.referral.code && (
          <View style={s.referralFooter}>
            <Text selectable style={s.code}>
              {data.referral.code}
            </Text>
            <Text style={s.small}>
              {data.referral.referredCount} referred · {data.referral.convertedCount} earned a reward
            </Text>
          </View>
        )}
      </GradientCard>
      {milestones.data ? (
        <Card>
          <SectionHeader
            title="Referral milestones"
            subtitle={`Earned so far: ${formatInr(milestones.data.earnedRewards)}`}
          />
          <View style={{ gap: 10, marginTop: 4 }}>
            {milestones.data.milestones.map((m) => {
              const done = m.achieved;
              return (
                <View key={m.referrals} style={s.milestoneRow}>
                  <View
                    style={[
                      s.milestoneDot,
                      { backgroundColor: done ? colors.success : colors.border },
                    ]}
                  >
                    <Text style={s.milestoneDotText}>{done ? '✓' : m.referrals}</Text>
                  </View>
                  <View style={s.flex}>
                    <Text style={s.milestoneLabel}>
                      {m.referrals} successful referral{m.referrals === 1 ? '' : 's'}
                    </Text>
                    <Text style={s.small}>
                      {done ? 'Reward earned' : 'Unlock this reward'}
                    </Text>
                  </View>
                  <Text style={[s.milestoneAmount, done && { color: colors.success }]}>
                    {formatInr(m.reward)}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text style={[s.small, { marginTop: 10 }]}>
            {milestones.data.convertedCount} referral{milestones.data.convertedCount === 1 ? ' has' : 's have'} earned a reward so far.
            {milestones.data.rewardPerReferral
              ? ` Earn ${formatInr(milestones.data.rewardPerReferral)} for each successful referral.`
              : ''}
          </Text>
          <Text style={s.small}>{successConditionsText(milestones.data.successConditions)}</Text>
        </Card>
      ) : null}
      <Card>
        <View style={s.row}>
          <IconTile name="briefcase" />
          <View style={s.flex}>
            <Text style={s.small}>Your Application Status</Text>
            <Text style={s.status}>{status ? applicationStatusLabel(status) : 'No application yet'}</Text>
            <Text style={s.small}>
              {application?.productName ??
                activeLoan?.productName ??
                (noReferralCode ? 'Funds are not available on this account.' : 'Start your loan journey today!')}
            </Text>
          </View>
        </View>
        {status && status !== 'DRAFT' ? (
          <View style={{ marginTop: 14 }}>
            <ApplicationTracker status={status} />
          </View>
        ) : null}
        {noReferralCode && !application && !activeLoan ? null : (
          <Button
            title={application || activeLoan ? 'View Application →' : 'Start Now →'}
            onPress={() =>
              application || activeLoan
                ? router.push(`/(app)/loans/${(application ?? activeLoan)!.id}`)
                : router.push('/(app)/loans/apply')
            }
            style={{ marginTop: 12 }}
          />
        )}
      </Card>
      {activeLoan && (
        <Card onPress={() => router.push(`/(app)/loans/${activeLoan.id}`)}>
          <SectionHeader title="Active funds" subtitle={activeLoan.productName} />
          <View style={s.row}>
            <StatTile label="Outstanding" value={formatInr(activeLoan.outstandingAmount)} />
            <Badge text={activeLoan.status.replace(/_/g, ' ')} variant="success" />
          </View>
        </Card>
      )}
      {data.repayment.nextInstallment && (
        <Card onPress={() => router.push('/(app)/repayments')}>
          <SectionHeader
            title="Next repayment"
            action={{ label: 'Pay EMI →', onPress: () => router.push('/(app)/repayments') }}
          />
          <StatTile
            label={`Installment ${data.repayment.nextInstallment.installmentNumber}`}
            value={formatInr(data.repayment.nextInstallment.amountDue)}
            hint={`Due ${formatDate(data.repayment.nextInstallment.dueDate)}`}
          />
        </Card>
      )}
    </ScreenWrapper>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  limitTitle: { fontSize: 15, color: colors.textPrimary, ...font.bold },
  kycTitle: { fontSize: 14, color: colors.textPrimary, ...font.semibold },
  small: { fontSize: 11, color: colors.textSecondary, lineHeight: 16, marginTop: 3 },
  smallButton: {
    marginTop: 0,
    minHeight: 40,
    paddingVertical: 8,
    paddingHorizontal: 14,
    alignSelf: 'flex-start',
    borderRadius: 12,
  },
  pill: {
    backgroundColor: '#FFFFFF26',
    borderRadius: 20,
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  pillText: { color: 'white', fontSize: 11 },
  heroTitle: {
    fontSize: 26,
    lineHeight: 30,
    color: 'white',
    ...font.bold,
    marginTop: 9,
    letterSpacing: -0.7,
  },
  heroDesc: { color: '#DFEDFF', fontSize: 13, lineHeight: 19, marginTop: 8 },
  whiteButton: {
    alignSelf: 'flex-start',
    marginTop: 12,
    paddingVertical: 9,
    paddingHorizontal: 14,
    minHeight: 40,
    borderRadius: 24,
    borderColor: '#D5E6FC',
  },
  actions: { flexDirection: 'row', gap: 9, marginTop: 4, marginBottom: spacing.xl },
  eyebrow: { color: colors.primary, fontSize: 10, ...font.bold, letterSpacing: 0.6 },
  referralTitle: {
    color: colors.textPrimary,
    fontSize: 21,
    ...font.bold,
    marginTop: 6,
    letterSpacing: -0.5,
  },
  description: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, marginTop: 6 },
  referralFooter: {
    borderTopWidth: 1,
    borderColor: '#BFE5EC',
    paddingVertical: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 4,
  },
  code: { color: colors.primary, fontSize: 12, ...font.bold },
  status: { color: colors.textPrimary, fontSize: 16, ...font.bold, marginTop: 3 },
  milestoneRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  milestoneDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  milestoneDotText: { color: 'white', fontSize: 12, ...font.bold },
  milestoneLabel: { color: colors.textPrimary, fontSize: 13, ...font.semibold },
  milestoneAmount: { color: colors.textPrimary, fontSize: 15, ...font.bold },
});
