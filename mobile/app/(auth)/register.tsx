import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
} from 'react-native';
import { Link, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/auth/auth-context';
import { GoogleSignInButton } from '@/auth/google-sign-in-button';
import { GoogleSignUpForm, type NewGoogleAccount } from '@/auth/google-sign-up-form';
import { REFERRAL_CODE_HINT, isReferralCode } from '@/lib/referral-conditions';

export default function RegisterScreen() {
  const { createAccount } = useAuth();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const [referralCode, setReferralCode] = useState(() =>
    typeof ref === 'string' && isReferralCode(ref) ? ref.trim().toUpperCase() : '',
  );
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleAccount, setGoogleAccount] = useState<NewGoogleAccount | null>(null);
  const [error, setError] = useState('');

  const handleRegister = async () => {
    if (loading || googleLoading) return;
    if (!firstName.trim() || !email.trim() || !password) {
      setError('Enter your first name, email and password.');
      return;
    }
    if (referralCode.trim() && !isReferralCode(referralCode)) {
      setError('Enter a valid referral code, or leave it blank.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await createAccount({
        firstName: firstName.trim(),
        lastName: lastName.trim() || undefined,
        email: email.trim(),
        password,
        referralCode: referralCode.trim().toUpperCase() || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Image
            source={require('../../assets/brand/logo-horizontal.png')}
            accessibilityLabel="RupayAid"
            accessibilityRole="image"
            style={styles.brand}
            resizeMode="contain"
          />
          <Text style={styles.title}>Create your account</Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {googleAccount ? (
          <GoogleSignUpForm
            account={googleAccount}
            initialReferralCode={referralCode}
            onError={setError}
            onCancel={() => {
              setError('');
              setGoogleAccount(null);
            }}
          />
        ) : (
        <View style={styles.form}>
          <View style={styles.row}>
            <View style={styles.halfField}>
              <Text style={styles.label}>First name</Text>
              <TextInput
                style={styles.input}
                placeholder="First"
                placeholderTextColor="#94A3B8"
                value={firstName}
                onChangeText={setFirstName}
                autoCapitalize="words"
                textContentType="givenName"
              />
            </View>
            <View style={styles.halfField}>
              <Text style={styles.label}>Last name (optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="Last"
                placeholderTextColor="#94A3B8"
                value={lastName}
                onChangeText={setLastName}
                autoCapitalize="words"
                textContentType="familyName"
              />
            </View>
          </View>

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            placeholder="you@example.com"
            placeholderTextColor="#94A3B8"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
          />

          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordWrap}>
            <TextInput
              style={[styles.input, styles.passwordInput]}
              placeholder="Min. 8 characters"
              placeholderTextColor="#94A3B8"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              textContentType="newPassword"
              autoComplete="password-new"
            />
            <TouchableOpacity
              style={styles.eyeButton}
              onPress={() => setShowPassword((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Referral code (optional)</Text>
          <TextInput style={styles.input} accessibilityLabel="Referral code (optional)"
            placeholder="RAP-ABCD2345" value={referralCode} onChangeText={setReferralCode}
            autoCapitalize="characters" autoCorrect={false} maxLength={12} />
          <Text style={styles.hint}>{REFERRAL_CODE_HINT}</Text>

          <TouchableOpacity
            style={[styles.button, (loading || googleLoading) && styles.buttonDisabled]}
            onPress={handleRegister}
            disabled={loading || googleLoading}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Create account</Text>
            )}
          </TouchableOpacity>

          <GoogleSignInButton
            disabled={loading}
            onError={setError}
            onBusyChange={setGoogleLoading}
            onNewAccount={setGoogleAccount}
          />

          <Link href="/(auth)/login" asChild>
            <TouchableOpacity style={styles.linkWrap}>
              <Text style={styles.link}>Already have an account? Sign in</Text>
            </TouchableOpacity>
          </Link>
        </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F8FD' },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  header: { marginBottom: 32, alignItems: 'center' },
  brand: { width: 174, height: 50, marginBottom: 12 },
  title: { fontSize: 16, color: '#64748B' },
  error: {
    backgroundColor: '#FEF2F2',
    color: '#DC2626',
    padding: 12,
    borderRadius: 8,
    fontSize: 14,
    marginBottom: 16,
    textAlign: 'center',
    overflow: 'hidden',
  },
  form: { gap: 8 },
  row: { flexDirection: 'row', gap: 12, marginTop: 8 },
  halfField: { flex: 1 },
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: '#334155',
    marginBottom: 4,
    marginTop: 8,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE8F7',
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    color: '#172554',
  },
  hint: { fontSize: 12, color: '#64748B', lineHeight: 17 },
  passwordWrap: { position: 'relative', justifyContent: 'center' },
  passwordInput: { paddingRight: 48 },
  eyeButton: {
    position: 'absolute',
    right: 12,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  button: {
    backgroundColor: '#0866D9',
    borderRadius: 10,
    padding: 16,
    alignItems: 'center',
    marginTop: 20,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  linkWrap: { alignItems: 'center', marginTop: 16 },
  link: { color: '#0866D9', fontSize: 14 },
});
