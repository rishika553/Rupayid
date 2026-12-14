import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  useEvaluateEligibility,
  useLoanProducts,
  useMyLoans,
  useMyReferral,
  useSaveLoanDraft,
  useUpdateLoanDraft,
  useSubmitLoanApplication,
} from '@/hooks/use-customer-data';
import {
  ScreenWrapper,
  Card,
  Button,
  InputField,
  PickerField,
  LoadingScreen,
  SectionHeader,
  ErrorState,
  Badge,
} from '@/ui/components';
import { colors, font, spacing } from '@/ui/theme';
import { formatInr } from '@/lib/format';
import { referralTierForCount } from '@/lib/referral-tiers';
import type { EligibilityResult } from '@/types';

const PURPOSES = ['Personal', 'Medical', 'Education', 'Home', 'Business', 'Vehicle', 'Other'] as const;
const EMPLOYMENT = ['Salaried', 'Self-employed', 'Business owner', 'Student', 'Other'] as const;

const PURPOSE_OPTIONS = PURPOSES.map((p) => ({ label: p, value: p }));
const EMPLOYMENT_OPTIONS = EMPLOYMENT.map((e) => ({ label: e, value: e }));

type FormValues = {
  amountRequested: number;
  tenureMonths: number;
  purpose: string;
  employmentType: string;
};

export default function LoanApplyIndexScreen() {
  const router = useRouter();
  const productsQuery = useLoanProducts();
  const loansQuery = useMyLoans();
  const referralQuery = useMyReferral();
  const saveDraft = useSaveLoanDraft();
  const updateDraft = useUpdateLoanDraft();
  const submitLoan = useSubmitLoanApplication();
  const evaluateEligibility = useEvaluateEligibility();

  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const existingDraft = (loansQuery.data || []).find((row) => row.status === 'DRAFT');
  const tier = referralTierForCount(referralQuery.data?.referredCount ?? 0);

  const [eligibility, setEligibility] = useState<EligibilityResult | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  const [typedAmount, setTypedAmount] = useState<number | null>(null);

  const smallestProduct = useMemo(() => {
    if (!products.length) return null;
    return [...products].sort((a, b) => Number(a.minAmount) - Number(b.minAmount))[0];
  }, [products]);

  const selectedProduct = useMemo(() => {
    if (!products.length) return null;
    const amt = typedAmount ?? 0;
    if (amt > 0) {
      const match = products
        .filter((p) => amt >= Number(p.minAmount) && amt <= Number(p.maxAmount))
        .sort((a, b) => Number(b.maxAmount) - Number(a.maxAmount))[0];
      if (match) {
        return {
          id: match.id,
          minAmount: Number(match.minAmount),
          maxAmount: Number(match.maxAmount),
          minTenureMonths: match.minTenureMonths ?? 1,
          maxTenureMonths: match.maxTenureMonths ?? 60,
        };
      }
    }
    const base = smallestProduct!;
    return {
      id: base.id,
      minAmount: Number(base.minAmount),
      maxAmount: Number(base.maxAmount),
      minTenureMonths: base.minTenureMonths ?? 1,
      maxTenureMonths: base.maxTenureMonths ?? 60,
    };
  }, [products, typedAmount, smallestProduct]);

  const effectiveMin = selectedProduct?.minAmount ?? 0;
  const effectiveMax = selectedProduct
    ? Math.min(selectedProduct.maxAmount, tier.maxAmount)
    : tier.maxAmount;
  const minTenure = selectedProduct?.minTenureMonths ?? 1;
  const maxTenure = selectedProduct?.maxTenureMonths ?? 60;

  const schema = useMemo(
    () =>
      z.object({
        amountRequested: z.coerce
          .number({ invalid_type_error: 'Enter the loan amount' })
          .min(effectiveMin, `Amount must be at least ${formatInr(effectiveMin)}`)
          .max(effectiveMax, `Amount must not exceed ${formatInr(effectiveMax)}`),
        tenureMonths: z.coerce
          .number({ invalid_type_error: 'Enter tenure in months' })
          .int('Tenure must be a whole number of months')
          .min(minTenure, `Tenure must be at least ${minTenure} month${minTenure === 1 ? '' : 's'}`)
          .max(maxTenure, `Tenure cannot be more than ${maxTenure} months`),
        purpose: z.string().min(1, 'Select the purpose of the loan'),
        employmentType: z.string().min(1, 'Select employment type'),
      }),
    [effectiveMin, effectiveMax, minTenure, maxTenure],
  );

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      amountRequested: undefined as unknown as number,
      tenureMonths: undefined as unknown as number,
      purpose: '',
      employmentType: '',
    },
  });

  useEffect(() => {
    if (!existingDraft) return;
    form.reset({
      amountRequested: Number(existingDraft.amountRequested),
      tenureMonths: existingDraft.tenureMonths,
      purpose: '',
      employmentType: '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingDraft?.id]);

  const watchedEmployment = form.watch('employmentType');

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!selectedProduct) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    let cancelled = false;
    debounceRef.current = setTimeout(() => {
      const empType = watchedEmployment || undefined;
      evaluateEligibility
        .mutateAsync({
          loanProductId: selectedProduct.id,
          ...(empType ? { employmentType: empType } : {}),
        })
        .then(
          (result) => {
            if (!cancelled) {
              setEligibility(result);
              setEligibilityError(null);
            }
          },
          (error) => {
            if (!cancelled) {
              setEligibility(null);
              setEligibilityError(
                error instanceof Error ? error.message : 'Could not check eligibility',
              );
            }
          },
        );
    }, 500);
    return () => {
      cancelled = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct?.id, watchedEmployment]);

  const onSubmit = form.handleSubmit(async (values) => {
    if (!selectedProduct) return;
    if (eligibility && !eligibility.eligible) {
      Alert.alert(
        'Not eligible yet',
        eligibility.reason || 'Complete KYC and profile details, then try again.',
      );
      return;
    }
    try {
      const payload = {
        loanProductId: selectedProduct.id,
        amountRequested: values.amountRequested,
        tenureMonths: values.tenureMonths,
        purpose: values.purpose,
        employmentType: values.employmentType,
      };
      const draft = existingDraft
        ? await updateDraft.mutateAsync({ id: existingDraft.id, ...payload })
        : await saveDraft.mutateAsync(payload);
      const submitted = await submitLoan.mutateAsync(draft.id);
      router.replace(`/(app)/loans/${submitted.id}`);
    } catch (e) {
      Alert.alert('Could not submit application', e instanceof Error ? e.message : 'Try again');
    }
  });

  if (productsQuery.isLoading || loansQuery.isLoading || referralQuery.isLoading) {
    return <LoadingScreen />;
  }

  if (productsQuery.error || !selectedProduct) {
    return (
      <ScreenWrapper>
        <SectionHeader title="Apply for a loan" />
        <ErrorState
          message="Loan applications are not available right now."
          onRetry={() => void productsQuery.refetch()}
        />
      </ScreenWrapper>
    );
  }

  const pending = saveDraft.isPending || updateDraft.isPending || submitLoan.isPending;
  const refCount = referralQuery.data?.referredCount ?? 0;

  return (
    <ScreenWrapper>
      <SectionHeader
        title="Apply for a loan"
        subtitle="Enter the required loan details and submit your application."
      />

      <Card>
        <Text style={styles.cardTitle}>Your loan cap: {formatInr(effectiveMax)}</Text>
        <Text style={styles.cardDesc}>
          Based on {refCount} successful referral{refCount === 1 ? '' : 's'}.
          {tier.nextMilestone
            ? ` Reach ${tier.nextMilestone.referralsNeeded} more referral${tier.nextMilestone.referralsNeeded === 1 ? '' : 's'} to unlock ${formatInr(tier.nextMilestone.maxAmount)}.`
            : ' You are at the highest tier.'}
        </Text>

        <View style={styles.field}>
          <Controller
            name="amountRequested"
            control={form.control}
            render={({ field, fieldState }) => (
              <InputField
                label="Loan amount (₹)"
                value={field.value ? String(field.value) : ''}
                onChangeText={(t) => {
                  const n = t ? Number(t.replace(/\D/g, '')) : NaN;
                  field.onChange(Number.isFinite(n) ? n : (undefined as unknown as number));
                  setTypedAmount(Number.isFinite(n) ? n : null);
                }}
                keyboardType="number-pad"
                placeholder={`${effectiveMin}`}
                error={fieldState.error?.message}
              />
            )}
          />
          {!form.formState.errors.amountRequested ? (
            <Text style={styles.hint}>
              Between {formatInr(effectiveMin)} and {formatInr(effectiveMax)}
            </Text>
          ) : null}
        </View>

        <View style={styles.field}>
          <Controller
            name="tenureMonths"
            control={form.control}
            render={({ field, fieldState }) => (
              <InputField
                label="Tenure (months)"
                value={field.value ? String(field.value) : ''}
                onChangeText={(t) =>
                  field.onChange(t ? Number(t.replace(/\D/g, '')) : (undefined as unknown as number))
                }
                keyboardType="number-pad"
                placeholder={`e.g. ${minTenure}`}
                maxLength={3}
                error={fieldState.error?.message}
              />
            )}
          />
          {!form.formState.errors.tenureMonths ? (
            <Text style={styles.hint}>
              Between {minTenure} and {maxTenure} months
            </Text>
          ) : null}
        </View>

        <Controller
          name="purpose"
          control={form.control}
          render={({ field, fieldState }) => (
            <PickerField
              label="Purpose of loan"
              value={field.value}
              options={PURPOSE_OPTIONS}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />

        <Controller
          name="employmentType"
          control={form.control}
          render={({ field, fieldState }) => (
            <PickerField
              label="Employment type"
              value={field.value}
              options={EMPLOYMENT_OPTIONS}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />

        {evaluateEligibility.isPending && !eligibility ? (
          <Text style={styles.hint}>Checking eligibility…</Text>
        ) : eligibilityError ? (
          <ErrorState message={eligibilityError} />
        ) : eligibility ? (
          <View style={styles.eligibility}>
            <Badge
              text={eligibility.eligible ? 'Eligible' : 'Not eligible'}
              variant={eligibility.eligible ? 'success' : 'danger'}
            />
            {eligibility.reason ? <Text style={styles.hint}>{eligibility.reason}</Text> : null}
            {eligibility.eligibleAmount ? (
              <Text style={styles.hint}>Approved up to {formatInr(eligibility.eligibleAmount)}</Text>
            ) : null}
          </View>
        ) : null}
      </Card>

      <View style={styles.footer}>
        <Button
          title="Cancel"
          variant="outline"
          onPress={() => router.back()}
          style={{ flex: 1 }}
        />
        <Button
          title={pending ? 'Submitting…' : 'Submit application'}
          variant="cta"
          onPress={onSubmit}
          loading={pending}
          disabled={Boolean(eligibility) && !eligibility?.eligible}
          style={{ flex: 1 }}
        />
      </View>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  cardTitle: { fontSize: 17, color: colors.textPrimary, ...font.semibold },
  cardDesc: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 4,
    marginBottom: spacing.lg,
    lineHeight: 18,
  },
  field: { marginBottom: spacing.sm },
  hint: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
  },
  eligibility: { gap: spacing.sm, marginTop: spacing.sm },
  footer: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
});
