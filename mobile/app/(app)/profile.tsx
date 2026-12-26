import { SelectField } from '@/ui/select-field';
import { INDIA_REGIONS, citiesForState } from '@/lib/india-locations';
import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Alert, Switch } from 'react-native';
import { useForm, Controller } from 'react-hook-form';
import { useRouter } from 'expo-router';
import { useAuth } from '@/auth/auth-context';
import {
  useCustomerProfile,
  useMyNotifications,
  useNotificationPreferences,
  useUpdateCustomerProfile,
  useUpdateNotificationPreferences,
  type NotificationPreferences,
} from '@/hooks/use-customer-data';
import { errorMessage } from '@/lib/error-message';
import {
  ScreenWrapper,
  Card,
  Button,
  InputField,
  LoadingScreen,
  Badge,
  SectionHeader,
  ErrorState,
} from '@/ui/components';
import { GradientCard, InfoCard } from '@/ui/premium';
import { colors, font, spacing, radius } from '@/ui/theme';

export default function ProfileScreen() {
  const router = useRouter();
  const { logout } = useAuth();
  const { data: profile, isLoading, refetch } = useCustomerProfile();
  const updateProfile = useUpdateCustomerProfile();
  const [editing, setEditing] = useState(false);

  const confirmLogout = () => {
    Alert.alert('Sign out?', 'You will need to sign in again to use the app.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  const form = useForm({
    defaultValues: {
      firstName: '',
      lastName: '',
      phoneNumber: '',
      occupation: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: '',
      pincode: '',
    },
  });

  useEffect(() => {
    if (profile) {
      form.reset({
        firstName: profile.personal.firstName || '',
        lastName: profile.personal.lastName || '',
        phoneNumber: profile.contact.phoneNumber || '',
        occupation: profile.personal.occupation || '',
        addressLine1: profile.address.addressLine1 || '',
        addressLine2: profile.address.addressLine2 || '',
        city: profile.address.city || '',
        state: profile.address.state || '',
        pincode: profile.address.pincode || '',
      });
    }
    // `form` is stable across renders; including it would trigger a reset on
    // every parent render and wipe in-progress edits. Key off `profile`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  const handleSave = form.handleSubmit(async (values) => {
    try {
      const body: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(values)) {
        if (v?.trim()) body[k] = v.trim();
      }
      // Optional, so it can also be cleared.
      body.lastName = values.lastName.trim();
      await updateProfile.mutateAsync(body);
      setEditing(false);
      Alert.alert('Saved', 'Profile updated successfully.');
    } catch (e) {
      Alert.alert('Error', errorMessage(e, 'Could not update profile'));
    }
  });

  if (isLoading) return <LoadingScreen />;
  if (!profile)
    return (
      <ScreenWrapper>
        <ErrorState message="Could not load profile." onRetry={() => void refetch()} />
      </ScreenWrapper>
    );

  return (
    <ScreenWrapper>
      <GradientCard tone="soft">
        <View style={s.headerRow}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>
              {(profile.personal.firstName?.[0] || 'U').toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>
              {profile.personal.firstName} {profile.personal.lastName}
            </Text>
            <Text style={s.email}>{profile.contact.email}</Text>
          </View>
        </View>
        <View style={s.badges}>
          <Badge
            text={profile.account.status}
            variant={profile.account.status === 'ACTIVE' ? 'success' : 'neutral'}
          />
          <Badge
            text={profile.kyc.status === 'APPROVED' ? '✓ KYC Verified' : `KYC: ${profile.kyc.status.replace(/_/g, ' ')}`}
            variant={profile.kyc.status === 'APPROVED' ? 'success' : 'info'}
          />
        </View>
        {profile.account.memberSince && (
          <Text style={s.meta}>Member since {profile.account.memberSince.slice(0, 10)}</Text>
        )}
      </GradientCard>

      {!editing ? (
        <>
          <SectionHeader
            title="Personal"
            action={{ label: 'Edit', onPress: () => setEditing(true) }}
          />
          <Card>
            <ProfileRow label="Phone" value={profile.contact.phoneNumber} />
            <ProfileRow label="DOB" value={profile.personal.dateOfBirth?.slice(0, 10)} />
            <ProfileRow label="Gender" value={profile.personal.gender} />
            <ProfileRow label="Occupation" value={profile.personal.occupation} />
            <ProfileRow label="Marital Status" value={profile.personal.maritalStatus} />
          </Card>

          <SectionHeader title="Address" />
          <Card>
            <ProfileRow
              label="Address"
              value={[profile.address.addressLine1, profile.address.addressLine2]
                .filter(Boolean)
                .join(', ')}
            />
            <ProfileRow label="City" value={profile.address.city} />
            <ProfileRow label="State" value={profile.address.state} />
            <ProfileRow label="Pincode" value={profile.address.pincode} />
          </Card>

          <SectionHeader title="KYC details" action={{ label: 'Check status →', onPress: () => router.push('/(app)/kyc') }} />
          <Card>
            <View style={s.kycRow}>
              <Text style={s.kycLabel}>Status</Text>
              <Badge
                text={profile.kyc.status === 'APPROVED' ? 'Verified' : profile.kyc.status.replace(/_/g, ' ')}
                variant={profile.kyc.status === 'APPROVED' ? 'success' : profile.kyc.status === 'REJECTED' ? 'danger' : 'info'}
              />
            </View>
            {profile.account.panLastFour ? <ProfileRow label="PAN" value={`****${profile.account.panLastFour}`} /> : null}
            {profile.account.aadhaarLastFour ? (
              <ProfileRow label="Aadhaar" value={`****${profile.account.aadhaarLastFour}`} />
            ) : null}
            {profile.account.identityLocked ? (
              <Text style={s.locked}>Identity details are locked after KYC approval</Text>
            ) : (
              <Button title="Complete KYC" variant="outline" onPress={() => router.push('/(app)/kyc')} />
            )}
          </Card>

          <SectionHeader title="Bank account" />
          <Card>
            {profile.account.bankName || profile.account.accountLastFour ? (
              <>
                <View style={s.kycRow}>
                  <Text style={s.kycLabel}>{profile.account.bankName || 'Bank'}</Text>
                  <Badge
                    text={profile.account.bankVerified ? 'Verified' : 'Not verified yet'}
                    variant={profile.account.bankVerified ? 'success' : 'warning'}
                  />
                </View>
                {profile.account.accountLastFour ? (
                  <ProfileRow label="Account" value={`****${profile.account.accountLastFour}`} />
                ) : null}
                <Text style={s.meta}>RupayAid checks this account before sending money. Payouts and funds go to this account.</Text>
              </>
            ) : (
              <Text style={s.meta}>Add your bank account during KYC to receive funds and payouts.</Text>
            )}
          </Card>

          <NotificationsSection onOpen={() => router.push('/(app)/notifications')} />

          <SectionHeader title="Quick actions" />
          <Card>
            <Button
              title="Request for Funds"
              variant="ghost"
              onPress={() => router.push('/(app)/loans/apply')}
            />
            <Button
              title="Pay EMI"
              variant="ghost"
              onPress={() => router.push('/(app)/repayments')}
            />
          </Card>
          <SectionHeader title="Account & security" />
          <InfoCard
            title="Your identity"
            description={
              profile.account.identityLocked
                ? 'Your verified identity details are protected from changes.'
                : 'Complete KYC to verify your account details.'
            }
            icon="lock-closed-outline"
          />
          <Card>
            <Button
              title="KYC verification"
              variant="ghost"
              onPress={() => router.push('/(app)/kyc')}
            />
            <Button title="Referrals" variant="ghost" onPress={() => router.push('/referral')} />
            <Button
              title="Legal & Policies"
              variant="ghost"
              onPress={() => router.push('/legal')}
            />
          </Card>

          <Button
            title="Sign out"
            variant="danger"
            onPress={confirmLogout}
            style={{ marginTop: spacing.xl }}
          />
        </>
      ) : (
        <>
          <SectionHeader
            title="Edit Profile"
            action={{ label: 'Cancel', onPress: () => setEditing(false) }}
          />
          <Card>
            <Controller
              name="firstName"
              control={form.control}
              render={({ field }) => (
                <InputField label="First Name" value={field.value} onChangeText={field.onChange} />
              )}
            />
            <Controller
              name="lastName"
              control={form.control}
              render={({ field }) => (
                <InputField label="Last Name (optional)" value={field.value} onChangeText={field.onChange} />
              )}
            />
            <Controller
              name="phoneNumber"
              control={form.control}
              render={({ field }) => (
                <InputField
                  label="Phone"
                  value={field.value}
                  onChangeText={field.onChange}
                  keyboardType="phone-pad"
                />
              )}
            />
            <Controller
              name="occupation"
              control={form.control}
              render={({ field }) => (
                <InputField label="Occupation" value={field.value} onChangeText={field.onChange} />
              )}
            />
            <Controller
              name="addressLine1"
              control={form.control}
              render={({ field }) => (
                <InputField
                  label="Address Line 1"
                  value={field.value}
                  onChangeText={field.onChange}
                />
              )}
            />
            <Controller
              name="addressLine2"
              control={form.control}
              render={({ field }) => (
                <InputField
                  label="Address Line 2"
                  value={field.value}
                  onChangeText={field.onChange}
                />
              )}
            />
            <Controller
              name="state"
              control={form.control}
              render={({ field }) => (
                <SelectField
                  label="State / Union Territory"
                  placeholder="Select state or UT"
                  value={field.value || ''}
                  options={INDIA_REGIONS.map((region) => ({ label: region.type === 'Union Territory' ? `${region.name} (UT)` : region.name, value: region.name }))}
                  onChange={(value) => {
                    field.onChange(value);
                    form.setValue('city', '');
                  }}
                />
              )}
            />
            <Controller
              name="city"
              control={form.control}
              render={({ field }) => (
                <SelectField
                  label="City / town"
                  placeholder={form.watch('state') ? 'Select city' : 'Choose a state first'}
                  disabled={!form.watch('state')}
                  value={field.value || ''}
                  options={citiesForState(form.watch('state')).map((city) => ({ label: city, value: city }))}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              name="pincode"
              control={form.control}
              render={({ field }) => (
                <InputField
                  label="Pincode"
                  value={field.value}
                  onChangeText={field.onChange}
                  keyboardType="number-pad"
                  maxLength={6}
                />
              )}
            />
            <Button
              title="Save Changes"
              onPress={handleSave}
              loading={updateProfile.isPending}
              style={{ marginTop: 8 }}
            />
          </Card>
        </>
      )}
    </ScreenWrapper>
  );
}

function ProfileRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <View style={s.profileRow}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{value || '—'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.textOnPrimary, ...font.bold, fontSize: 22 },
  name: { fontSize: 18, color: colors.textPrimary, ...font.bold },
  email: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  meta: { fontSize: 12, color: colors.textMuted, marginTop: 6 },
  profileRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  rowLabel: { fontSize: 13, color: colors.textSecondary, ...font.medium },
  rowValue: {
    fontSize: 13,
    color: colors.textPrimary,
    ...font.semibold,
    maxWidth: '60%',
    textAlign: 'right',
  },
  locked: { fontSize: 12, color: colors.warning, marginTop: 8, fontStyle: 'italic' },
  kycRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  kycLabel: { fontSize: 14, color: colors.textPrimary, ...font.semibold },
});

const PREF_LABELS: Array<{ key: keyof NotificationPreferences; label: string }> = [
  { key: 'kyc', label: 'KYC updates' },
  { key: 'funds', label: 'Funds requests' },
  { key: 'repayments', label: 'EMI reminders & payments' },
  { key: 'referrals', label: 'Referrals & rewards' },
  { key: 'account', label: 'Account updates' },
];

function NotificationsSection({ onOpen }: { onOpen: () => void }) {
  const inbox = useMyNotifications();
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const unread = inbox.data?.unreadCount ?? 0;
  const toggle = (key: keyof NotificationPreferences, channel: 'email' | 'sms', value: boolean) => {
    if (!prefs.data) return;
    update.mutate(
      { [key]: { ...prefs.data[key], [channel]: value } },
      { onError: (error) => Alert.alert('Could not save', errorMessage(error, 'Please try again.')) },
    );
  };
  return (
    <>
      <SectionHeader title="Notifications" />
      <Card>
        <Button
          title={unread ? `Notification history (${unread} unread)` : 'Notification history'}
          variant="ghost"
          onPress={onOpen}
        />
      </Card>
      <Card>
        <Text style={notif.title}>Notification preferences</Text>
        <Text style={notif.hint}>In-app notifications are always on. Choose where else we can reach you.</Text>
        <View style={notif.headRow}>
          <Text style={[notif.cell, { flex: 1 }]} />
          <Text style={notif.cell}>Email</Text>
          <Text style={notif.cell}>SMS</Text>
        </View>
        {PREF_LABELS.map(({ key, label }) => (
          <View key={key} style={notif.row}>
            <Text style={notif.label}>{label}</Text>
            {(['email', 'sms'] as const).map((channel) => (
              <View key={channel} style={notif.switchCell}>
                <Switch
                  accessibilityLabel={`${label} by ${channel}`}
                  value={prefs.data?.[key]?.[channel] ?? true}
                  disabled={!prefs.data || update.isPending}
                  onValueChange={(value) => toggle(key, channel, value)}
                />
              </View>
            ))}
          </View>
        ))}
      </Card>
    </>
  );
}

const notif = StyleSheet.create({
  title: { fontSize: 15, color: colors.textPrimary, ...font.semibold },
  hint: { fontSize: 12, color: colors.textSecondary, marginTop: 4, marginBottom: 8 },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  cell: { width: 64, textAlign: 'center', fontSize: 11, color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  label: { flex: 1, fontSize: 13, color: colors.textPrimary },
  switchCell: { width: 64, alignItems: 'center' },
});
