import { useState } from 'react';
import { View, Text, StyleSheet, Share, Linking, Alert } from 'react-native';
import { useMyReferral, useReferralMilestones } from '@/hooks/use-customer-data';
import { successConditionsText } from '@/lib/referral-conditions';
import { useReferralStatistics } from '@/hooks/use-referrals';
import type { ReferralMe } from '@/types';
import { formatDate, formatInr } from '@/lib/format';
import { referralInviteMessage, referralInviteUrl } from '@/lib/referral-link';
import { ScreenWrapper, Card, Button, Badge, EmptyState, LoadingScreen, SectionHeader } from '@/ui/components';
import { GradientCard, ReferralIllustration } from '@/ui/premium';
import { colors, font, spacing } from '@/ui/theme';

export default function ReferralScreen() {
  const code = useMyReferral();
  const stats = useReferralStatistics();
  const rewardSettings = useReferralMilestones();
  const [message, setMessage] = useState('');

  async function share() {
    if (!code.data?.code) return;
    try {
      await Share.share({ message: referralInviteMessage(code.data.code) });
    } catch {
      setMessage('Unable to open sharing. Please try again.');
    }
  }

  async function shareOnWhatsApp() {
    if (!code.data?.code) return;
    const text = `Hi! ${referralInviteMessage(code.data.code)}`;
    const url = `whatsapp://send?text=${encodeURIComponent(text)}`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
        return;
      }
    } catch {
      // fall through
    }
    Alert.alert('WhatsApp not installed', 'Please install WhatsApp to share directly.');
  }

  if (code.isLoading) return <LoadingScreen />;
  if (code.isError || !code.data) return <ScreenWrapper><Card>
    <Text style={s.body}>Unable to load your referral code.</Text>
    <Button title="Retry" onPress={() => void code.refetch()} />
  </Card></ScreenWrapper>;

  return <ScreenWrapper>
    <GradientCard tone="referral">
      <View style={s.row}>
        <View style={{ flex: 1 }}><Text style={s.title}>Refer a friend</Text>
          <Text style={s.body}>Help someone take their next step with RupayAid.</Text></View>
        <ReferralIllustration />
      </View>
      <Text style={s.label}>YOUR REFERRAL CODE</Text>
      <Text selectable style={s.code}>{code.data.code || 'Unavailable'}</Text>
      {code.data.code ? <Text selectable style={s.link}>{referralInviteUrl(code.data.code)}</Text> : null}
      <Button title="Share on WhatsApp" onPress={shareOnWhatsApp} disabled={!code.data.code} />
      <Button title="More sharing options" variant="outline" onPress={share} disabled={!code.data.code} style={{ marginTop: 8 }} />
      {!!message && <Text accessibilityRole="alert" style={[s.message, { color: colors.danger }]}>{message}</Text>}
    </GradientCard>

    {stats.data ? <>
      <View style={s.row}>
        {([
          ['Total referrals', code.data.progress.total],
          ['Pending', code.data.progress.pending],
          ['Successful', code.data.progress.successful],
        ] as const).map(([label, value]) =>
          <View key={label} style={s.stat}><Text style={s.number}>{value}</Text><Text style={s.label}>{label}</Text></View>)}
      </View>
      <ReferralLimit progress={code.data.progress} />
      {stats.data.rewards ? <Card>
        <SectionHeader title="Your rewards" />
        <View style={s.rewardRow}>
          <Text style={s.rewardLabel}>Earned (credited)</Text>
          <Text style={[s.rewardValue, { color: colors.success }]}>{formatInr(stats.data.rewards.earnedAmount)}</Text>
        </View>
        <View style={s.rewardRow}>
          <Text style={s.rewardLabel}>Approved – awaiting credit</Text>
          <Text style={s.rewardValue}>{stats.data.rewards.approvedCount}</Text>
        </View>
        <View style={s.rewardRow}>
          <Text style={s.rewardLabel}>Pending – friend hasn’t finished yet</Text>
          <Text style={s.rewardValue}>{stats.data.rewards.pendingCount}</Text>
        </View>
        {rewardSettings.data?.rewardPerReferral ? (
          <View style={s.rewardRow}>
            <Text style={s.rewardLabel}>Reward per successful referral</Text>
            <Text style={s.rewardValue}>{formatInr(rewardSettings.data.rewardPerReferral)}</Text>
          </View>
        ) : null}
        <Text style={[s.label, { marginTop: 8 }]}>
          {successConditionsText(rewardSettings.data?.successConditions)} Rewards are then credited by RupayAid.
        </Text>
      </Card> : null}
    </> : <Card><Text style={s.body}>{stats.isError ? 'Unable to load referral counts.' : 'Loading referral counts…'}</Text>
      {stats.isError && <Button title="Retry counts" onPress={() => void stats.refetch()} />}</Card>}

    <Card>
      <SectionHeader title="Sign-ups using your link" />
      {code.data.referred.length ? code.data.referred.map((row) => (
        <View key={row.id} style={s.historyRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{[row.firstName, row.lastName].filter(Boolean).join(' ') || 'Name not added'}</Text>
            <Text style={s.label}>Mobile: {row.mobile || 'Not added yet'}</Text>
            <Text style={s.label}>Joined {formatDate(row.createdAt)}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4, maxWidth: '50%' }}>
            <Badge text={STAGE[row.stage].label} variant={STAGE[row.stage].variant} />
            <Text style={[s.label, { textAlign: 'right' }]}>{rewardText(row)}</Text>
          </View>
        </View>
      )) : (
        <EmptyState
          title="No referrals yet"
          description="Share your code. Friends who sign up with it appear here with their progress and your reward."
          actionTitle={code.data.code ? 'Share your code' : undefined}
          onAction={() => void share()}
        />
      )}
    </Card>
  </ScreenWrapper>;
}

type Referred = ReferralMe['referred'][number];

const STAGE: Record<Referred['stage'], { label: string; variant: 'success' | 'warning' | 'info' | 'neutral' }> = {
  REGISTERED: { label: 'Registered', variant: 'info' },
  KYC_COMPLETED: { label: 'KYC Completed', variant: 'warning' },
  SUCCESSFUL: { label: 'Successful Referral', variant: 'success' },
  INACTIVE: { label: 'Account inactive', variant: 'neutral' },
};

function rewardText(row: Referred) {
  if (row.rewardState === 'CREDITED') return row.rewardAmount ? `${formatInr(row.rewardAmount)} reward credited` : 'Reward credited';
  if (row.rewardState === 'APPROVED') return 'Reward waiting to be credited';
  if (row.rewardState === 'INVALID') return 'No reward';
  return 'Reward pending';
}

function ReferralLimit({ progress }: { progress: ReferralMe['progress'] }) {
  if (progress.limitBasis === 'NO_REFERRAL_CODE') return null;
  const next = progress.nextLimit;
  return <Card>
    <SectionHeader title="Funds unlocked by referrals" />
    <View style={s.rewardRow}>
      <Text style={s.rewardLabel}>Your funds limit</Text>
      <Text style={s.rewardValue}>{formatInr(progress.currentLimit)}</Text>
    </View>
    <View style={s.rewardRow}>
      <Text style={s.rewardLabel}>Extra unlocked so far</Text>
      <Text style={[s.rewardValue, { color: colors.success }]}>{formatInr(progress.unlockedAmount)}</Text>
    </View>
    <Text style={[s.label, { marginTop: 8 }]}>
      A referral counts towards your limit once your friend’s KYC is approved.
      {next ? ` ${next.referralsNeeded} more will raise it to ${formatInr(next.maxAmount)}.` : ''}
    </Text>
  </Card>;
}

const s = StyleSheet.create({
  title: { fontSize: 26, color: colors.textPrimary, ...font.bold },
  body: { fontSize: 13, color: colors.textSecondary, lineHeight: 20, marginBottom: 10 },
  label: { fontSize: 11, color: colors.textSecondary },
  code: { fontSize: 24, color: colors.primary, ...font.bold, marginVertical: spacing.md, letterSpacing: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
  stat: { flex: 1, backgroundColor: colors.surface, padding: 12, borderRadius: 16, alignItems: 'center' },
  number: { fontSize: 24, color: colors.primary, ...font.bold },
  message: { marginTop: 12, fontSize: 14, lineHeight: 20 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: colors.border, paddingVertical: 12 },
  name: { fontSize: 15, color: colors.textPrimary, ...font.semibold },
  link: { fontSize: 12, color: colors.textSecondary, marginBottom: 12 },
  rewardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderColor: colors.border },
  rewardLabel: { fontSize: 13, color: colors.textSecondary, flex: 1 },
  rewardValue: { fontSize: 16, color: colors.textPrimary, ...font.bold },
});
