'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from '@rupayaid/ui';
import { Badge, statusTone } from '@/components/ui/badge';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/feedback';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyReferral, useReferralMilestones, useValidateReferral } from '@/hooks/use-customer-data';
import { successConditionsText } from '@/lib/referral-conditions';
import { formatDate, formatInr, statusLabel } from '@/lib/format';
import type { ReferralMe } from '@/lib/types';
import { useToast } from '@/components/ui/toaster';

const validateSchema = z.object({
  code: z.string().regex(/^RAP-[A-Za-z0-9]{8}$/i, 'Use a code like RAP-ABCD2345'),
});

const STAGE: Record<ReferralMe['referred'][number]['stage'], { label: string; tone: 'info' | 'warning' | 'success' | 'neutral' }> = {
  REGISTERED: { label: 'Registered', tone: 'info' },
  KYC_COMPLETED: { label: 'KYC Completed', tone: 'warning' },
  SUCCESSFUL: { label: 'Successful Referral', tone: 'success' },
  INACTIVE: { label: 'Account inactive', tone: 'neutral' },
};

function rewardText(row: ReferralMe['referred'][number]) {
  if (row.rewardState === 'CREDITED') return row.rewardAmount ? `${formatInr(row.rewardAmount)} reward credited` : 'Reward credited';
  if (row.rewardState === 'APPROVED') return 'Reward waiting to be credited';
  if (row.rewardState === 'INVALID') return 'No reward';
  return 'Reward pending';
}

function validateMessage(reason?: string) {
  if (reason === 'self') {
    return 'You cannot use your own referral code.';
  }
  if (reason === 'limit') {
    return 'This code cannot accept more referrals.';
  }
  if (reason === 'invalid_format') {
    return 'Enter a code like RAP-ABCD2345.';
  }
  return 'That referral code is not valid.';
}

export default function ReferralPage() {
  const { toast } = useToast();
  const query = useMyReferral();
  const rewards = useReferralMilestones();
  const validate = useValidateReferral();
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const form = useForm<z.infer<typeof validateSchema>>({
    resolver: zodResolver(validateSchema),
    defaultValues: { code: '' },
  });
  const data = query.data;
  const [origin, setOrigin] = useState('');
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);
  const invitePath = data?.invitePath || (data?.code ? `/login?ref=${data.code}` : '');
  const shareUrl = origin && invitePath ? `${origin}${invitePath}` : invitePath;

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: 'Copied', description: label });
    } catch {
      toast({ title: label, description: text });
    }
  }

  async function share() {
    if (!data?.code) {
      return;
    }
    const text = `Use my RupayAid referral code ${data.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'RupayAid referral', text, url: shareUrl });
        return;
      } catch {
        // User cancelled or share is unavailable; fall back to copy.
      }
    }
    await copy(`${text}\n${shareUrl}`, 'Referral details copied');
  }

  function shareOnWhatsApp() {
    if (!data?.code) return;
    const message = `Hi! Join RupayAid with my referral code ${data.code}. Sign up here: ${shareUrl}`;
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function onValidate(values: z.infer<typeof validateSchema>) {
    setCheckResult(null);
    try {
      const result = await validate.mutateAsync(values.code.trim().toUpperCase());
      setCheckResult(result.valid ? 'This referral code is valid.' : validateMessage(result.reason));
    } catch (error) {
      setCheckResult(error instanceof Error ? error.message : 'Could not check that code');
    }
  }

  if (query.isLoading) {
    return <Skeleton className="h-48" />;
  }
  if (query.error || !data) {
    return <ErrorState message="Unable to load your referral code." onRetry={() => void query.refetch()} />;
  }

  return (
    <div>
      <PageHeader
        title="Referrals"
        description="Share your unique code when someone opens a RupayAid account."
      />
      <Card className="mb-6">
        <CardHeader>
          <CardDescription>Your code</CardDescription>
          <CardTitle className="font-mono tracking-wide">{data.code || '—'}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Referral link</p>
            <p className="mt-1 break-all font-mono text-sm">{data.code ? shareUrl : '—'}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button disabled={!data.code} onClick={() => data.code && void copy(data.code, 'Referral code copied')}>
              Copy code
            </Button>
            <Button
              variant="outline"
              disabled={!data.code}
              onClick={() => data.code && void copy(shareUrl, 'Invite link copied')}
            >
              Copy invite link
            </Button>
            <Button
              variant="outline"
              disabled={!data.code}
              onClick={shareOnWhatsApp}
              className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            >
              Share on WhatsApp
            </Button>
            <Button variant="outline" disabled={!data.code} onClick={() => void share()}>
              More sharing options
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">Created {formatDate(data.codeCreatedAt)}</p>
        </CardContent>
      </Card>

      <ReferralProgress progress={data.progress} />

      {rewards.data ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="text-lg">Referral rewards</CardTitle>
            <CardDescription>{successConditionsText(rewards.data.successConditions)} Rewards are credited by RupayAid.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {rewards.data.rewardPerReferral ? (
              <p>
                Earn <span className="font-semibold">{formatInr(rewards.data.rewardPerReferral)}</span> for each successful referral.
              </p>
            ) : null}
            <ul className="space-y-2">
              {rewards.data.milestones.map((m) => (
                <li
                  key={m.referrals}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 ${m.achieved ? 'border-emerald-300 bg-emerald-50' : ''}`}
                >
                  <span>
                    {m.achieved ? '✓ ' : ''}
                    {m.referrals} successful referral{m.referrals === 1 ? '' : 's'}
                  </span>
                  <span className="font-mono">{formatInr(m.reward)}</span>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground">
              {rewards.data.convertedCount} earned a reward so far · {formatInr(rewards.data.earnedRewards)} credited to you.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-lg">Check a referral code</CardTitle>
          <CardDescription>Confirm a code before someone uses it at sign-in.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3 sm:grid-cols-[1fr_auto]" onSubmit={form.handleSubmit(onValidate)} noValidate>
            <div className="space-y-2">
              <Label htmlFor="checkCode">Code</Label>
              <Input id="checkCode" className="uppercase" placeholder="RAP-ABCD2345" {...form.register('code')} />
              {form.formState.errors.code ? (
                <p className="text-sm text-destructive">{form.formState.errors.code.message}</p>
              ) : null}
            </div>
            <div className="flex items-end">
              <Button type="submit" variant="outline" disabled={validate.isPending}>
                {validate.isPending ? 'Checking…' : 'Validate'}
              </Button>
            </div>
          </form>
          {checkResult ? <p className="mt-3 text-sm">{checkResult}</p> : null}
        </CardContent>
      </Card>

      {data.referredBy ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="text-lg">You joined with a referral</CardTitle>
            <CardDescription>
              {data.referredBy.firstName} {data.referredBy.lastName} · {formatDate(data.referredBy.acceptedAt)}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Badge tone={statusTone(data.referredBy.status)}>{statusLabel(data.referredBy.status)}</Badge>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Sign-ups using your link</CardTitle>
          <CardDescription>
            {data.referredCount} friend{data.referredCount === 1 ? '' : 's'} signed up with your code.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.referred.length === 0 ? (
            <EmptyState
              title="No referrals yet"
              description="Share your code. Friends who sign up with it appear here with their progress and your reward."
            />
          ) : (
            <ul className="space-y-3">
              {data.referred.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
                >
                  <span className="min-w-0">
                    <span className="font-medium">
                      {[row.firstName, row.lastName].filter(Boolean).join(' ') || 'Name not added'}
                    </span>
                    <span className="mt-1 block text-muted-foreground">Mobile: {row.mobile || 'Not added yet'}</span>
                    <span className="block text-muted-foreground">Joined {formatDate(row.createdAt)}</span>
                  </span>
                  <span className="text-right">
                    <Badge tone={STAGE[row.stage].tone}>{STAGE[row.stage].label}</Badge>
                    <span className="mt-1 block text-xs text-muted-foreground">{rewardText(row)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <p className="mt-4 text-sm text-muted-foreground">
        <Link className="text-primary underline-offset-4 hover:underline" href="/dashboard">
          Back to dashboard
        </Link>
      </p>
    </div>
  );
}

function ReferralProgress({ progress }: { progress: ReferralMe['progress'] }) {
  const tiles = [
    ['Total referrals', String(progress.total)],
    ['Successful', String(progress.successful)],
    ['Pending', String(progress.pending)],
    ['Extra funds unlocked', formatInr(progress.unlockedAmount)],
  ];
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-lg">Referral progress</CardTitle>
        <CardDescription>A referral counts towards your funds limit once your friend’s KYC is approved.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-muted/60 px-4 py-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 font-display text-xl font-extrabold text-primary">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm">
          {progress.limitBasis === 'NO_REFERRAL_CODE' ? (
            'You can still earn referral rewards, but funds are only available to customers who joined with a referral code.'
          ) : (
            <>
              Your eligible funds limit is <span className="font-semibold">{formatInr(progress.currentLimit)}</span>.
              {progress.nextLimit
                ? ` ${progress.nextLimit.referralsNeeded} more successful referral${progress.nextLimit.referralsNeeded === 1 ? '' : 's'} raises it to ${formatInr(progress.nextLimit.maxAmount)}.`
                : ''}
            </>
          )}
        </p>
      </CardContent>
    </Card>
  );
}
