import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from './auth-context';
import type { GooglePreview } from './session';
import { REFERRAL_CODE_HINT, isReferralCode } from '@/lib/referral-conditions';
import { Button, InputField } from '@/ui/components';
import { colors, font } from '@/ui/theme';

export type NewGoogleAccount = GooglePreview & { idToken: string };

/** Last step for a new Google customer: check the name and add a referral code. */
export function GoogleSignUpForm({
  account,
  initialReferralCode = '',
  onError,
  onCancel,
}: {
  account: NewGoogleAccount;
  initialReferralCode?: string;
  onError: (message: string) => void;
  onCancel: () => void;
}) {
  const { signInWithGoogle } = useAuth();
  const [firstName, setFirstName] = useState(account.firstName);
  const [lastName, setLastName] = useState(account.lastName);
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (loading) return;
    if (!firstName.trim()) return onError('Enter your first name.');
    if (referralCode.trim() && !isReferralCode(referralCode)) {
      return onError('Enter a valid referral code, or leave it blank.');
    }
    onError('');
    setLoading(true);
    try {
      await signInWithGoogle(account.idToken, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        referralCode: referralCode.trim().toUpperCase() || undefined,
      });
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Google sign-up failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View>
      <Text style={s.title}>Finish creating your account</Text>
      <Text style={s.hint}>Signed in with Google as {account.email}</Text>
      <InputField label="First name" value={firstName} onChangeText={setFirstName} autoCapitalize="words" />
      <InputField label="Last name (optional)" value={lastName} onChangeText={setLastName} autoCapitalize="words" />
      <InputField
        label="Referral code (optional)"
        value={referralCode}
        onChangeText={setReferralCode}
        autoCapitalize="characters"
        maxLength={12}
        placeholder="RAP-ABCD2345"
      />
      <Text style={s.hint}>{REFERRAL_CODE_HINT}</Text>
      <Button title="Create account" onPress={() => void submit()} loading={loading} />
      <Button title="Use another way to sign in" variant="ghost" onPress={onCancel} disabled={loading} style={{ marginTop: 8 }} />
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 18, color: colors.textPrimary, ...font.bold, marginBottom: 4 },
  hint: { fontSize: 13, color: colors.textSecondary, lineHeight: 19, marginBottom: 16 },
});
