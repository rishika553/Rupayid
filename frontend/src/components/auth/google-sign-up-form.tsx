'use client';

import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input } from '@rupayaid/ui';
import { Label } from '@/components/ui/label';
import { REFERRAL_CODE_HINT } from '@/lib/referral-conditions';

const schema = z.object({
  firstName: z.string().trim().min(1, 'Enter your first name').max(80, 'First name is too long'),
  lastName: z.string().trim().max(80, 'Last name is too long'),
  referralCode: z.string().trim().regex(/^$|^RAP-[A-Za-z0-9]{8}$/i, 'Use a code like RAP-ABCD2345'),
});
export type GoogleSignUpValues = z.infer<typeof schema>;

/** Last step for a new Google user: confirm the details Google shared and add a referral code. */
export function GoogleSignUpForm({
  email,
  defaults,
  error,
  onSubmit,
  onCancel,
}: {
  email: string;
  defaults: GoogleSignUpValues;
  error: string | null;
  onSubmit: (values: GoogleSignUpValues) => Promise<void>;
  onCancel: () => void;
}) {
  const form = useForm<GoogleSignUpValues>({ resolver: zodResolver(schema), defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;
  return (
    <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <div className="space-y-2">
        <Label htmlFor="google-email">Email from Google</Label>
        <Input id="google-email" value={email} readOnly className="bg-muted" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="google-first-name">First name</Label>
          <Input id="google-first-name" autoComplete="given-name" aria-invalid={Boolean(errors.firstName)} {...form.register('firstName')} />
          {errors.firstName ? <p className="text-sm text-destructive">{errors.firstName.message}</p> : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="google-last-name">Last name (optional)</Label>
          <Input id="google-last-name" autoComplete="family-name" aria-invalid={Boolean(errors.lastName)} {...form.register('lastName')} />
          {errors.lastName ? <p className="text-sm text-destructive">{errors.lastName.message}</p> : null}
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="google-referral">Referral code (optional)</Label>
        <Input id="google-referral" className="uppercase" placeholder="RAP-ABCD2345" aria-invalid={Boolean(errors.referralCode)} {...form.register('referralCode')} />
        {errors.referralCode ? (
          <p className="text-sm text-destructive">{errors.referralCode.message}</p>
        ) : (
          <p className="text-xs text-muted-foreground">{REFERRAL_CODE_HINT}</p>
        )}
      </div>
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      <Button className="w-full" type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Creating account…' : 'Create account with Google'}
      </Button>
      <Button className="w-full" type="button" variant="ghost" disabled={isSubmitting} onClick={onCancel}>
        Use another sign-in method
      </Button>
    </form>
  );
}
