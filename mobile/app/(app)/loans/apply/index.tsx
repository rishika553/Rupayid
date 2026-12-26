import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useForm, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  useEvaluateEligibility,
  useFundsLimit,
  useLoanProducts,
  useMyLoans,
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
import type { EligibilityResult, RepaymentFrequency } from '@/types';
import { durationRange, FREQUENCY_LABEL, FREQUENCY_UNIT, REQUEST_FREQUENCIES } from '@/lib/funds-estimate';

const EMPLOYMENT = ['Salaried', 'Self-employed', 'Business owner', 'Student', 'Other'] as const;

const EMPLOYMENT_OPTIONS = EMPLOYMENT.map((e) => ({ label: e, value: e }));

type FormValues = {
  amountRequested: number;
  tenureMonths: number;
  employmentType: string;
};

type SelectedProduct = {
  id: string;
  minAmount: number;
  maxAmount: number;
  minTenureMonths: number;
  maxTenureMonths: number;
  annualRate: number;
  allowedFrequencies: RepaymentFrequency[];
  durationOptions: Partial<Record<RepaymentFrequency, number[]>>;
};

function toSelected(product: {
  id: string;
  minAmount: number | string;
  maxAmount: number | string;
  minTenureMonths: number;
  maxTenureMonths: number;
  interest?: { annualRate: number | string };
  baseInterestRate?: number | string;
  allowedFrequencies?: RepaymentFrequency[];
  durationOptions?: Partial<Record<RepaymentFrequency, number[]>>;
}): SelectedProduct {
  return {
    id: product.id,
    minAmount: Number(product.minAmount),
    maxAmount: Number(product.maxAmount),
    minTenureMonths: product.minTenureMonths ?? 1,
    maxTenureMonths: product.maxTenureMonths ?? 365,
    annualRate: Number(product.interest?.annualRate ?? product.baseInterestRate ?? 0),
    allowedFrequencies: REQUEST_FREQUENCIES,
    durationOptions: product.durationOptions ?? {},
  };
}

export default function LoanApplyIndexScreen() {
  const router = useRouter();
  const productsQuery = useLoanProducts();
  const loansQuery = useMyLoans();
  const saveDraft = useSaveLoanDraft();
  const updateDraft = useUpdateLoanDraft();
  const submitLoan = useSubmitLoanApplication();
  const evaluateEligibility = useEvaluateEligibility();
  const limitQuery = useFundsLimit();
  const limit = limitQuery.data;

  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const existingDraft = (loansQuery.data || []).find((row) => row.status === 'DRAFT');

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
      if (match) return toSelected(match);
    }
    return toSelected(smallestProduct!);
  }, [products, typedAmount, smallestProduct]);

  const effectiveMin = selectedProduct?.minAmount ?? 0;
  // The product maximum, further limited by the customer's successful-referral tier.
  const effectiveMax = selectedProduct
    ? Math.min(selectedProduct.maxAmount, limit?.maxAmount ?? selectedProduct.maxAmount)
    : 0;
  const blocked = limit ? !limit.canRequestFunds && !existingDraft : false;
  const [frequency, setFrequency] = useState<RepaymentFrequency>('MONTHLY');
  const { min: minTenure, max: maxTenure } = durationRange(
    selectedProduct?.minTenureMonths ?? 1,
    selectedProduct?.maxTenureMonths ?? 365,
    frequency,
  );
  useEffect(() => {
    if (!selectedProduct) return;
    const draftFrequency = existingDraft?.repaymentFrequency;
    const allowed = selectedProduct.allowedFrequencies;
    setFrequency((current) =>
      draftFrequency && allowed.includes(draftFrequency) ? draftFrequency : allowed.includes(current) ? current : allowed[0],
    );
  }, [selectedProduct, existingDraft?.repaymentFrequency]);
  const unit = FREQUENCY_UNIT[frequency];
  const durationChoices = selectedProduct?.durationOptions[frequency];

  const schema = useMemo(
    () =>
      z.object({
        amountRequested: z.coerce
          .number({ invalid_type_error: 'Enter the funds amount' })
          .min(effectiveMin, `Amount must be at least ${formatInr(effectiveMin)}`)
          .max(
            effectiveMax,
            effectiveMax > 0
              ? limit && limit.maxAmount < (selectedProduct?.maxAmount ?? 0)
                ? `Your funds limit is ${formatInr(effectiveMax)}. Refer more friends to unlock more.`
                : `Amount must not exceed ${formatInr(effectiveMax)}`
              : 'Funds unlock after your first successful referral',
          ),
        tenureMonths: z.coerce
          .number({ invalid_type_error: 'Choose a repayment duration' })
          .int('Duration must be a whole number')
          .min(minTenure, `Duration must be at least ${minTenure} ${unit}`)
          .max(maxTenure, `Duration cannot be more than ${maxTenure} ${unit}`)
          .refine(
            (value) => !durationChoices?.length || durationChoices.includes(value),
            `Choose one of: ${(durationChoices ?? []).join(', ')} ${unit}`,
          ),
        employmentType: z.string().min(1, 'Select employment type'),
      }),
    [effectiveMin, effectiveMax, minTenure, maxTenure, unit, durationChoices, limit, selectedProduct?.maxAmount],
  );

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      amountRequested: undefined as unknown as number,
      tenureMonths: undefined as unknown as number,
      employmentType: '',
    },
  });

  useEffect(() => {
    if (!existingDraft) return;
    form.reset({
      amountRequested: Number(existingDraft.amountRequested),
      tenureMonths: existingDraft.tenureMonths,
      employmentType: '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingDraft?.id]);

  const watchedEmployment = form.watch('employmentType');

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!selectedProduct || !limit || blocked) return;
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
  }, [selectedProduct?.id, watchedEmployment, Boolean(limit), blocked]);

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
        repaymentFrequency: frequency,
        employmentType: values.employmentType,
      };
      const draft = existingDraft
        ? await updateDraft.mutateAsync({ id: existingDraft.id, ...payload })
        : await saveDraft.mutateAsync(payload);
      const submitted = await submitLoan.mutateAsync(draft.id);
      router.replace(`/(app)/loans/submitted/${submitted.id}` as never);
    } catch (e) {
      Alert.alert('Could not submit application', e instanceof Error ? e.message : 'Try again');
    }
  });

  if (productsQuery.isLoading || loansQuery.isLoading || limitQuery.isLoading) {
    return <LoadingScreen />;
  }
  if (limit && blocked) {
    const needsKyc = !limit.kycReady;
    const kycInReview = ['SUBMITTED', 'UNDER_REVIEW'].includes(limit.kycStatus || '');
    return (
      <ScreenWrapper>
        <SectionHeader title="Request for Funds" />
        <Card>
          <Text style={styles.cardDesc}>{limit.reason}</Text>
          {limit.basis === 'NO_REFERRAL_CODE' ? null : needsKyc ? (
            <Button
              title={kycInReview ? 'View KYC status' : 'Complete KYC'}
              onPress={() => router.push(kycInReview ? '/(app)/kyc/status' : '/(app)/kyc')}
              style={{ marginTop: 12 }}
            />
          ) : limit.maxAmount <= 0 ? (
            <Button title="Invite friends" onPress={() => router.push('/(app)/referral')} style={{ marginTop: 12 }} />
          ) : null}
          <Button title="Back to My Funds" variant="outline" onPress={() => router.push('/(app)/loans')} style={{ marginTop: 8 }} />
        </Card>
      </ScreenWrapper>
    );
  }

  if (productsQuery.error || !selectedProduct) {
    return (
      <ScreenWrapper>
        <SectionHeader title="Request for Funds" />
        <ErrorState
          message="Funds requests are not available right now."
          onRetry={() => void productsQuery.refetch()}
        />
      </ScreenWrapper>
    );
  }

  const pending = saveDraft.isPending || updateDraft.isPending || submitLoan.isPending;

  return (
    <ScreenWrapper>
      <SectionHeader
        title="Request for Funds"
        subtitle="Enter the funds details and submit your request."
      />

      <Card>
        <Text style={styles.cardDesc}>
          Request between {formatInr(effectiveMin)} and {formatInr(effectiveMax)}.
        </Text>

        <View style={styles.field}>
          <Controller
            name="amountRequested"
            control={form.control}
            render={({ field, fieldState }) => (
              <InputField
                label="Funds amount (₹)"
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

        {selectedProduct.allowedFrequencies.length > 1 ? (
          <PickerField
            label="Repayment frequency"
            value={frequency}
            options={selectedProduct.allowedFrequencies.map((value) => ({ label: FREQUENCY_LABEL[value], value }))}
            onChange={(value) => {
              setFrequency(value as RepaymentFrequency);
              form.setValue('tenureMonths', undefined as unknown as number);
            }}
          />
        ) : null}

        <View style={styles.field}>
          <Controller
            name="tenureMonths"
            control={form.control}
            render={({ field, fieldState }) =>
              durationChoices?.length ? (
                <PickerField
                  label={frequency === 'ONE_TIME' ? 'Number of days' : `Repayment duration (${unit})`}
                  value={field.value ? String(field.value) : ''}
                  options={durationChoices.map((value) => ({ label: `${value} ${unit}`, value: String(value) }))}
                  onChange={(value) => field.onChange(Number(value))}
                  error={fieldState.error?.message}
                />
              ) : (
                <InputField
                  label={frequency === 'ONE_TIME' ? 'Number of days' : `Repayment duration (${unit})`}
                  value={field.value ? String(field.value) : ''}
                  onChangeText={(t) =>
                    field.onChange(t ? Number(t.replace(/\D/g, '')) : (undefined as unknown as number))
                  }
                  keyboardType="number-pad"
                  placeholder={`e.g. ${minTenure}`}
                  maxLength={3}
                  error={fieldState.error?.message}
                />
              )
            }
          />
          {!form.formState.errors.tenureMonths && !durationChoices?.length ? (
            <Text style={styles.hint}>
              Between {minTenure} and {maxTenure} {unit}
            </Text>
          ) : null}
        </View>

        <Text style={styles.hint}>
          Interest, total payable and your EMI schedule are set by RupayAid when your request is approved. You will see
          them before any money is sent.
        </Text>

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
  estimate: { backgroundColor: colors.surface, borderRadius: 12, padding: spacing.md, gap: 4, marginBottom: spacing.md },
  estimateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  estimateValue: { fontSize: 14, color: colors.textPrimary, ...font.semibold },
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
