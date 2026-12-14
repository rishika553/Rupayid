'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from '@rupayaid/ui';
import { Label } from '@/components/ui/label';
import { ErrorState } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import {
  useEvaluateEligibility,
  useLoanProducts,
  useMyLoans,
  useMyReferral,
  useSaveLoanDraft,
  useSubmitLoanApplication,
  useUpdateLoanDraft,
} from '@/hooks/use-customer-data';
import { EligibilityResultCard } from '@/components/loans/eligibility-result';
import { formatInr } from '@/lib/format';
import { referralTierForCount, type ReferralTier } from '@/lib/referral-tiers';
import type { EligibilityResult } from '@/lib/types';

const PURPOSES = ['Personal', 'Medical', 'Education', 'Home', 'Business', 'Vehicle', 'Other'] as const;
const EMPLOYMENT = ['Salaried', 'Self-employed', 'Business owner', 'Student', 'Other'] as const;

type SelectedProduct = {
  id: string;
  minAmount: number;
  maxAmount: number;
  minTenureMonths: number;
  maxTenureMonths: number;
};

function buildSchema(product: SelectedProduct | null, tier: ReferralTier) {
  const maxAmount = product ? Math.min(product.maxAmount, tier.maxAmount) : tier.maxAmount;
  const minAmount = product?.minAmount ?? 1000;
  const minTenure = product?.minTenureMonths ?? 1;
  const maxTenure = product?.maxTenureMonths ?? 60;
  return z.object({
    amountRequested: z.coerce
      .number({ invalid_type_error: 'Enter the loan amount' })
      .min(minAmount, `Amount must be at least ${formatInr(minAmount)}`)
      .max(maxAmount, `Amount must not exceed ${formatInr(maxAmount)}`),
    tenureMonths: z.coerce
      .number({ invalid_type_error: 'Enter tenure in months' })
      .int('Tenure must be a whole number of months')
      .min(minTenure, `Tenure must be at least ${minTenure} month${minTenure === 1 ? '' : 's'}`)
      .max(maxTenure, `Tenure cannot be more than ${maxTenure} months`),
    purpose: z.string().min(1, 'Select the purpose of the loan'),
    employmentType: z.string().min(1, 'Select employment type'),
  });
}

type FormValues = {
  amountRequested: number;
  tenureMonths: number;
  purpose: string;
  employmentType: string;
};

export function LoanApplyForm() {
  const router = useRouter();
  const { toast } = useToast();
  const productsQuery = useLoanProducts();
  const loansQuery = useMyLoans();
  const referralQuery = useMyReferral();
  const saveDraft = useSaveLoanDraft();
  const updateDraft = useUpdateLoanDraft();
  const submitLoan = useSubmitLoanApplication();
  const evaluateEligibility = useEvaluateEligibility();

  const products = useMemo(
    () => (Array.isArray(productsQuery.data) ? productsQuery.data : []),
    [productsQuery.data],
  );
  const existingDraft = (loansQuery.data || []).find((row) => row.status === 'DRAFT');
  const [eligibility, setEligibility] = useState<EligibilityResult | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  const [typedAmount] = useState<number | null>(null);

  const tier = referralTierForCount(referralQuery.data?.referredCount ?? 0);

  const smallestProduct = useMemo(() => {
    if (!products.length) return null;
    return [...products].sort((a, b) => Number(a.minAmount) - Number(b.minAmount))[0];
  }, [products]);

  const selectedProduct: SelectedProduct | null = useMemo(() => {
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

  const effectiveMax = selectedProduct
    ? Math.min(selectedProduct.maxAmount, tier.maxAmount)
    : tier.maxAmount;
  const effectiveMin = selectedProduct?.minAmount ?? 0;

  const schema = useMemo(() => buildSchema(selectedProduct, tier), [selectedProduct, tier]);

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
  }, [existingDraft?.id, existingDraft?.amountRequested, existingDraft?.tenureMonths]);

  const watchedEmployment = form.watch('employmentType') || undefined;

  useEffect(() => {
    if (!selectedProduct) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void evaluateEligibility
        .mutateAsync({ loanProductId: selectedProduct.id, employmentType: watchedEmployment })
        .then(
          (result) => {
            if (!cancelled) {
              setEligibility(result);
              setEligibilityError(null);
            }
          },
          (error: unknown) => {
            if (!cancelled) {
              setEligibility(null);
              setEligibilityError(error instanceof Error ? error.message : 'Could not check eligibility');
            }
          },
        );
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct?.id, watchedEmployment]);

  async function onSubmit(values: FormValues) {
    if (!selectedProduct) return;
    if (eligibility && !eligibility.eligible) {
      toast({
        title: 'Not eligible yet',
        description: eligibility.reason || 'Complete KYC and profile details, then try again.',
        variant: 'destructive',
      });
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
      toast({ title: 'Application submitted', description: submitted.applicationNumber });
      router.replace(`/loans/${submitted.id}`);
    } catch (error) {
      toast({
        title: 'Could not submit application',
        description: error instanceof Error ? error.message : 'Try again',
        variant: 'destructive',
      });
    }
  }

  if (productsQuery.isLoading || loansQuery.isLoading || referralQuery.isLoading) {
    return <Skeleton className="h-72" />;
  }
  if (productsQuery.error || !selectedProduct) {
    return (
      <ErrorState
        message="Loan applications are not available right now."
        onRetry={() => void productsQuery.refetch()}
      />
    );
  }

  const pending = saveDraft.isPending || updateDraft.isPending || submitLoan.isPending;
  const refCount = referralQuery.data?.referredCount ?? 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Loan details</CardTitle>
        <CardDescription>
          Fill in the required details to apply. KYC must be complete before we can accept the application.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="font-medium">Your current loan cap: {formatInr(effectiveMax)}</p>
          <p className="text-muted-foreground">
            Based on {refCount} successful referral{refCount === 1 ? '' : 's'}.
            {tier.nextMilestone
              ? ` Reach ${tier.nextMilestone.referralsNeeded} more referral${tier.nextMilestone.referralsNeeded === 1 ? '' : 's'} to unlock ${formatInr(tier.nextMilestone.maxAmount)}.`
              : ' You are at the highest tier.'}
          </p>
        </div>

        <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <div className="space-y-2">
            <Label htmlFor="amountRequested">Loan amount (₹)</Label>
            <Input
              id="amountRequested"
              type="number"
              inputMode="numeric"
              min={effectiveMin}
              max={effectiveMax}
              aria-invalid={Boolean(form.formState.errors.amountRequested)}
              {...form.register('amountRequested')}
            />
            {form.formState.errors.amountRequested ? (
              <p className="text-sm text-destructive">{form.formState.errors.amountRequested.message}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                Between {formatInr(effectiveMin)} and {formatInr(effectiveMax)}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="tenureMonths">Tenure (months)</Label>
            <Input
              id="tenureMonths"
              type="number"
              inputMode="numeric"
              min={selectedProduct.minTenureMonths}
              max={selectedProduct.maxTenureMonths}
              step={1}
              placeholder={`e.g. ${selectedProduct.minTenureMonths}`}
              aria-invalid={Boolean(form.formState.errors.tenureMonths)}
              {...form.register('tenureMonths')}
            />
            {form.formState.errors.tenureMonths ? (
              <p className="text-sm text-destructive">{form.formState.errors.tenureMonths.message}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                Between {selectedProduct.minTenureMonths} and {selectedProduct.maxTenureMonths} months
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="purpose">Purpose of loan</Label>
            <select
              id="purpose"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              {...form.register('purpose')}
            >
              <option value="">Select purpose</option>
              {PURPOSES.map((purpose) => (
                <option key={purpose} value={purpose}>
                  {purpose}
                </option>
              ))}
            </select>
            {form.formState.errors.purpose ? (
              <p className="text-sm text-destructive">{form.formState.errors.purpose.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="employmentType">Employment type</Label>
            <select
              id="employmentType"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              {...form.register('employmentType')}
            >
              <option value="">Select employment</option>
              {EMPLOYMENT.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            {form.formState.errors.employmentType ? (
              <p className="text-sm text-destructive">{form.formState.errors.employmentType.message}</p>
            ) : null}
          </div>

          <EligibilityResultCard
            result={eligibility}
            loading={evaluateEligibility.isPending && !eligibility}
            error={eligibilityError}
          />

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => router.push('/loans')}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || (Boolean(eligibility) && !eligibility?.eligible)}>
              {pending ? 'Submitting…' : 'Submit application'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
