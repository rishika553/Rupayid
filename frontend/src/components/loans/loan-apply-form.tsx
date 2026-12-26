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
  useFundsLimit,
  useLoanProducts,
  useMyLoans,
  useSaveLoanDraft,
  useSubmitLoanApplication,
  useUpdateLoanDraft,
} from '@/hooks/use-customer-data';
import { EligibilityResultCard } from '@/components/loans/eligibility-result';
import { FundsLimitCard } from '@/components/loans/funds-limit-card';
import { formatInr } from '@/lib/format';
import type { EligibilityResult, RepaymentFrequency } from '@/lib/types';
import { durationRange, FREQUENCY_LABEL, FREQUENCY_UNIT, REQUEST_FREQUENCIES } from '@/lib/funds-estimate';

const EMPLOYMENT = ['Salaried', 'Self-employed', 'Business owner', 'Student', 'Other'] as const;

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

function buildSchema(product: SelectedProduct | null, frequency: RepaymentFrequency, limitMax: number | null) {
  const productMax = product?.maxAmount ?? Number.MAX_SAFE_INTEGER;
  const maxAmount = limitMax == null ? productMax : Math.min(productMax, limitMax);
  const minAmount = product?.minAmount ?? 1000;
  const { min: minTenure, max: maxTenure } = durationRange(product?.minTenureMonths ?? 1, product?.maxTenureMonths ?? 365, frequency);
  const unit = FREQUENCY_UNIT[frequency];
  const options = product?.durationOptions[frequency];
  const tenure = z.coerce
    .number({ invalid_type_error: 'Choose a repayment duration' })
    .int('Duration must be a whole number')
    .min(minTenure, `Duration must be at least ${minTenure} ${unit}`)
    .max(maxTenure, `Duration cannot be more than ${maxTenure} ${unit}`);
  return z.object({
    amountRequested: z.coerce
      .number({ invalid_type_error: 'Enter the funds amount' })
      .min(minAmount, `Amount must be at least ${formatInr(minAmount)}`)
      .max(
        maxAmount,
        maxAmount > 0
          ? limitMax != null && limitMax < productMax
            ? `Your funds limit is ${formatInr(maxAmount)}. Refer more friends to unlock more.`
            : `Amount must not exceed ${formatInr(maxAmount)}`
          : 'You cannot request funds yet',
      ),
    tenureMonths: options?.length
      ? tenure.refine((value) => options.includes(value), `Choose one of: ${options.join(', ')} ${unit}`)
      : tenure,
    employmentType: z.string().min(1, 'Select employment type'),
  });
}

type FormValues = {
  amountRequested: number;
  tenureMonths: number;
  employmentType: string;
};

function toSelected(product: {
  id: string;
  minAmount: number | string;
  maxAmount: number | string;
  minTenureMonths: number;
  maxTenureMonths: number;
  interest?: { annualRate: number | string };
  baseInterestRate?: number | string;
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

export function LoanApplyForm() {
  const router = useRouter();
  const { toast } = useToast();
  const productsQuery = useLoanProducts();
  const loansQuery = useMyLoans();
  const saveDraft = useSaveLoanDraft();
  const updateDraft = useUpdateLoanDraft();
  const submitLoan = useSubmitLoanApplication();
  const evaluateEligibility = useEvaluateEligibility();
  const limitQuery = useFundsLimit();
  const limit = limitQuery.data;

  const products = useMemo(
    () => (Array.isArray(productsQuery.data) ? productsQuery.data : []),
    [productsQuery.data],
  );
  const existingDraft = (loansQuery.data || []).find((row) => row.status === 'DRAFT');
  const [eligibility, setEligibility] = useState<EligibilityResult | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  const [typedAmount] = useState<number | null>(null);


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
      if (match) return toSelected(match);
    }
    return toSelected(smallestProduct!);
  }, [products, typedAmount, smallestProduct]);

  const effectiveMax = selectedProduct
    ? Math.min(selectedProduct.maxAmount, limit?.maxAmount ?? selectedProduct.maxAmount)
    : 0;
  const effectiveMin = selectedProduct?.minAmount ?? 0;

  const [frequency, setFrequency] = useState<RepaymentFrequency>('MONTHLY');
  useEffect(() => {
    if (!selectedProduct) return;
    const draftFrequency = existingDraft?.repaymentFrequency;
    const allowed = selectedProduct.allowedFrequencies;
    setFrequency((current) =>
      draftFrequency && allowed.includes(draftFrequency) ? draftFrequency : allowed.includes(current) ? current : allowed[0],
    );
  }, [selectedProduct, existingDraft?.repaymentFrequency]);

  const limitMax = limit?.maxAmount ?? null;
  const schema = useMemo(() => buildSchema(selectedProduct, frequency, limitMax), [selectedProduct, frequency, limitMax]);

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
  }, [existingDraft?.id, existingDraft?.amountRequested, existingDraft?.tenureMonths]);

  const watchedEmployment = form.watch('employmentType') || undefined;

  const blocked = limit ? !limit.canRequestFunds && !existingDraft : false;

  useEffect(() => {
    if (!selectedProduct || !limit || blocked) return;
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
  }, [selectedProduct?.id, watchedEmployment, Boolean(limit), blocked]);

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
        repaymentFrequency: frequency,
        employmentType: values.employmentType,
      };
      const draft = existingDraft
        ? await updateDraft.mutateAsync({ id: existingDraft.id, ...payload })
        : await saveDraft.mutateAsync(payload);
      const submitted = await submitLoan.mutateAsync(draft.id);
      router.replace(`/loans/${submitted.id}/submitted`);
    } catch (error) {
      toast({
        title: 'Could not submit application',
        description: error instanceof Error ? error.message : 'Try again',
        variant: 'destructive',
      });
    }
  }

  if (productsQuery.isLoading || loansQuery.isLoading || limitQuery.isLoading) {
    return <Skeleton className="h-72" />;
  }
  if (limit && blocked) {
    return (
      <div>
        <FundsLimitCard limit={limit} />
        <Button type="button" variant="outline" onClick={() => router.push('/loans')}>
          Back to My Funds
        </Button>
      </div>
    );
  }
  if (productsQuery.error || !selectedProduct) {
    return (
      <ErrorState
        message="Funds requests are not available right now."
        onRetry={() => void productsQuery.refetch()}
      />
    );
  }

  const pending = saveDraft.isPending || updateDraft.isPending || submitLoan.isPending;
  const unit = FREQUENCY_UNIT[frequency];
  const durationChoices = selectedProduct.durationOptions[frequency];
  const range = durationRange(selectedProduct.minTenureMonths, selectedProduct.maxTenureMonths, frequency);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Funds details</CardTitle>
        <CardDescription>
          Fill in the details to request funds. KYC must be complete before we can accept the request.
        </CardDescription>
      </CardHeader>
      <CardContent>

        <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <div className="space-y-2">
            <Label htmlFor="amountRequested">Funds amount (₹)</Label>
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

          {selectedProduct.allowedFrequencies.length > 1 ? (
            <div className="space-y-2">
              <Label htmlFor="repaymentFrequency">Repayment frequency</Label>
              <select
                id="repaymentFrequency"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={frequency}
                onChange={(event) => {
                  setFrequency(event.target.value as RepaymentFrequency);
                  form.setValue('tenureMonths', undefined as unknown as number);
                }}
              >
                {selectedProduct.allowedFrequencies.map((value) => (
                  <option key={value} value={value}>{FREQUENCY_LABEL[value]}</option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="tenureMonths">{frequency === 'ONE_TIME' ? 'Number of days' : `Repayment duration (${unit})`}</Label>
            {durationChoices?.length ? (
              <select
                id="tenureMonths"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                aria-invalid={Boolean(form.formState.errors.tenureMonths)}
                {...form.register('tenureMonths')}
              >
                <option value="">Choose duration</option>
                {durationChoices.map((value) => (
                  <option key={value} value={value}>{value} {unit}</option>
                ))}
              </select>
            ) : (
              <Input
                id="tenureMonths"
                type="number"
                inputMode="numeric"
                min={range.min}
                max={range.max}
                step={1}
                placeholder={`e.g. ${frequency === 'ONE_TIME' ? 15 : range.min}`}
                aria-invalid={Boolean(form.formState.errors.tenureMonths)}
                {...form.register('tenureMonths')}
              />
            )}
            {form.formState.errors.tenureMonths ? (
              <p className="text-sm text-destructive">{form.formState.errors.tenureMonths.message}</p>
            ) : durationChoices?.length ? null : (
              <p className="text-sm text-muted-foreground">
                Between {range.min} and {range.max} {unit}
              </p>
            )}
          </div>

          <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
            Interest, total payable and your EMI schedule are set by RupayAid when your request is approved. You will see them before any money is sent.
          </p>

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
