'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { ReferralSettings, ReferralSuccessConditions } from '@/lib/admin-api-client';
import { formatInr } from '@/lib/format';

type MilestoneRow = { referrals: string; reward: string };

const CONDITION_LABELS: Array<{ key: keyof ReferralSuccessConditions; label: string; hint: string }> = [
  { key: 'kycApproved', label: 'Friend’s KYC is approved', hint: 'Identity verified by RupayAid staff.' },
  { key: 'fundsDisbursed', label: 'Friend has received funds', hint: 'At least one successful transfer to their bank.' },
  { key: 'firstEmiPaid', label: 'Friend has paid their first EMI', hint: 'At least one installment marked paid.' },
];

export default function AdminReferralSettingsPage() {
  const query = useQuery({
    queryKey: ['admin', 'referrals', 'settings'],
    queryFn: () => requireAdminApi(adminApiClient.referralSettings()),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Referral settings"
        description="Funds limits, reward amounts, milestones and when a referral counts as successful. Customers see changes within 30 seconds."
      />
      {query.isLoading ? (
        <Skeleton className="h-64" />
      ) : query.isError || !query.data ? (
        <ErrorState message="Unable to load referral settings." onRetry={() => void query.refetch()} />
      ) : (
        <>
          <FundsRuleCard settings={query.data} />
          <FundsTiersCard settings={query.data} />
          <RewardPerReferralCard settings={query.data} />
          <MilestonesCard settings={query.data} />
          <SuccessConditionsCard settings={query.data} />
          <Card>
            <CardContent className="space-y-1 p-4 text-sm text-muted-foreground">
              <p>
                Commission on interest paid by referred customers is configured separately in{' '}
                <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/admin/commissions/config">
                  Commissions → Policy configuration
                </Link>
                .
              </p>
              <p>
                Each referral can be credited only once: the credit is recorded on the referral with a guarded update, and a
                second attempt is rejected.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function useSaveSettings(successTitle: string) {
  const cache = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: (body: Partial<ReferralSettings>) => requireAdminApi(adminApiClient.referralSettingsUpdate(body)),
    onSuccess: async () => {
      toast({ title: successTitle, description: 'Customers see the change within 30 seconds.' });
      await cache.invalidateQueries({ queryKey: ['admin', 'referrals', 'settings'] });
    },
    onError: (error) =>
      toast({ title: 'Unable to save', description: error instanceof Error ? error.message : undefined, variant: 'destructive' }),
  });
}

/** Funds limit for customers who signed up with a referral code (referral.funds_rule). */
function FundsRuleCard({ settings }: { settings: ReferralSettings }) {
  const { baseAmount, perReferralAmount } = settings.fundsRule;
  const [base, setBase] = useState(String(baseAmount));
  const [step, setStep] = useState(String(perReferralAmount));
  useEffect(() => {
    setBase(String(baseAmount));
    setStep(String(perReferralAmount));
  }, [baseAmount, perReferralAmount]);
  const save = useSaveSettings('Funds eligibility saved');
  const valid = [base, step].every((value) => /^\d+$/.test(value.trim())) && Number(base) > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Funds eligibility with a referral code</CardTitle>
        <CardDescription>
          Customers who sign up with a valid referral code start at the first amount, and each successful referral (the friend’s KYC
          is approved) adds the second. New customers without a code cannot request funds.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <Label htmlFor="fundsBase">Starting limit (₹)</Label>
            <Input id="fundsBase" inputMode="numeric" className="w-40" value={base} onChange={(e) => setBase(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="fundsStep">Added per successful referral (₹)</Label>
            <Input id="fundsStep" inputMode="numeric" className="w-40" value={step} onChange={(e) => setStep(e.target.value)} />
          </div>
          <Button
            size="sm"
            disabled={!valid || save.isPending}
            onClick={() => save.mutate({ fundsRule: { baseAmount: Number(base), perReferralAmount: Number(step) } })}
          >
            {save.isPending ? 'Saving…' : 'Save eligibility'}
          </Button>
        </div>
        {valid ? (
          <p className="text-xs text-muted-foreground">
            {[0, 1, 2, 3].map((n) => `${n} → ${formatInr(Number(base) + n * Number(step))}`).join(' · ')}
          </p>
        ) : (
          <p className="text-xs text-destructive">Enter whole rupee amounts, with a starting limit above ₹0.</p>
        )}
      </CardContent>
    </Card>
  );
}

type TierRow = { minReferrals: string; maxAmount: string };

function tierLabel(count: number) {
  return count === 0 ? 'No successful referrals yet' : `${count} successful referral${count === 1 ? '' : 's'}`;
}

/** How much a customer can request, by their number of successful referrals (referral.funds_tiers). */
function FundsTiersCard({ settings }: { settings: ReferralSettings }) {
  const toRows = (s: ReferralSettings) =>
    s.fundsTiers.map((t) => ({ minReferrals: String(t.minReferrals), maxAmount: String(t.maxAmount) }));
  const [rows, setRows] = useState<TierRow[]>(() => toRows(settings));
  useEffect(() => setRows(toRows(settings)), [settings]);
  const save = useSaveSettings('Funds limits saved');

  const issues = useMemo(() => {
    const out: string[] = [];
    const counts = rows.map((r) => Number(r.minReferrals));
    if (!rows.length) out.push('Add at least one row.');
    if (rows.some((r) => r.minReferrals.trim() === '' || !Number.isInteger(Number(r.minReferrals)) || Number(r.minReferrals) < 0)) {
      out.push('Referral counts must be whole numbers (0 or more).');
    }
    if (!counts.includes(0)) out.push('Include a row for 0 referrals (use ₹0 to lock funds until the first referral).');
    if (new Set(counts).size !== counts.length) out.push('Each referral count can appear only once.');
    if (rows.some((r) => r.maxAmount.trim() === '' || !(Number(r.maxAmount) >= 0))) out.push('Limits must be ₹0 or more.');
    return out;
  }, [rows]);

  const cell = 'h-9 rounded-lg border bg-background px-2 text-sm';
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Funds limit for older accounts without a code</CardTitle>
        <CardDescription>
          Applies only to accounts created before the referral code rule that did not use a code. The most they can request, based on how many of their referrals are successful (the friend signed up with their link
          and the friend’s KYC is approved). Customers with more referrals than the highest row keep the highest limit. The product’s
          own maximum still applies.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 text-xs font-medium text-muted-foreground">
          <span>Successful referrals</span>
          <span>Maximum funds (₹)</span>
          <span />
        </div>
        {rows.map((row, index) => (
          <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
            <input aria-label={`Tier ${index + 1} referrals`} className={cell} inputMode="numeric" value={row.minReferrals}
              onChange={(e) => setRows((rs) => rs.map((r, i) => (i === index ? { ...r, minReferrals: e.target.value } : r)))} />
            <input aria-label={`Tier ${index + 1} maximum`} className={cell} inputMode="numeric" value={row.maxAmount}
              onChange={(e) => setRows((rs) => rs.map((r, i) => (i === index ? { ...r, maxAmount: e.target.value } : r)))} />
            <Button size="sm" variant="ghost" disabled={rows.length === 1}
              onClick={() => setRows((rs) => rs.filter((_, i) => i !== index))}>Remove</Button>
          </div>
        ))}
        {issues.length ? <ul className="list-disc pl-5 text-xs text-destructive">{issues.map((m) => <li key={m}>{m}</li>)}</ul> : null}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setRows((rs) => [...rs, { minReferrals: '', maxAmount: '' }])}>Add row</Button>
          <Button
            size="sm"
            disabled={issues.length > 0 || save.isPending}
            onClick={() =>
              save.mutate({
                fundsTiers: rows
                  .map((r) => ({ minReferrals: Number(r.minReferrals), maxAmount: Number(r.maxAmount), label: tierLabel(Number(r.minReferrals)) }))
                  .sort((a, b) => a.minReferrals - b.minReferrals),
              })
            }
          >
            {save.isPending ? 'Saving…' : 'Save funds limits'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Current: {settings.fundsTiers.map((t) => `${t.minReferrals} → ${formatInr(t.maxAmount)}`).join(' · ')}
        </p>
      </CardContent>
    </Card>
  );
}

function RewardPerReferralCard({ settings }: { settings: ReferralSettings }) {
  const [value, setValue] = useState(settings.rewardPerReferral != null ? String(settings.rewardPerReferral) : '');
  useEffect(() => setValue(settings.rewardPerReferral != null ? String(settings.rewardPerReferral) : ''), [settings.rewardPerReferral]);
  const save = useSaveSettings('Reward per referral saved');
  const trimmed = value.trim();
  const amount = Number(trimmed);
  const invalid = trimmed !== '' && (!(amount > 0) || Math.round(amount * 100) !== amount * 100);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Reward per successful referral</CardTitle>
        <CardDescription>
          Pre-filled when you credit a referral, and shown to customers. You can still adjust the amount for an individual credit.
          Leave empty to enter the amount each time.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="rewardPerReferral">Amount (₹)</Label>
          <Input id="rewardPerReferral" inputMode="decimal" className="w-40" value={value} placeholder="Not set" onChange={(e) => setValue(e.target.value)} />
        </div>
        <Button
          size="sm"
          disabled={invalid || save.isPending}
          onClick={() => save.mutate({ rewardPerReferral: trimmed === '' ? null : amount })}
        >
          {save.isPending ? 'Saving…' : 'Save reward'}
        </Button>
        {invalid ? <p className="w-full text-xs text-destructive">Enter a positive amount with up to 2 decimals.</p> : null}
      </CardContent>
    </Card>
  );
}

function MilestonesCard({ settings }: { settings: ReferralSettings }) {
  const toRows = (s: ReferralSettings) => s.milestones.map((m) => ({ referrals: String(m.referrals), reward: String(m.reward) }));
  const [rows, setRows] = useState<MilestoneRow[]>(() => toRows(settings));
  useEffect(() => setRows(toRows(settings)), [settings]);
  const save = useSaveSettings('Reward milestones saved');

  const issues = useMemo(() => {
    const out: string[] = [];
    const counts = rows.map((r) => Number(r.referrals));
    if (!rows.length) out.push('Add at least one milestone.');
    if (counts.some((n) => !Number.isInteger(n) || n < 1)) out.push('Referral targets must be whole numbers of 1 or more.');
    if (new Set(counts).size !== counts.length) out.push('Each referral target can appear only once.');
    if (rows.some((r) => !(Number(r.reward) > 0))) out.push('Rewards must be more than ₹0.');
    return out;
  }, [rows]);

  const cell = 'h-9 rounded-lg border bg-background px-2 text-sm';
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Referral milestones</CardTitle>
        <CardDescription>
          Targets shown on the customer home screen with their reward. Change the number of successful referrals needed and the
          reward for each.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 text-xs font-medium text-muted-foreground">
          <span>Successful referrals needed</span>
          <span>Reward (₹)</span>
          <span />
        </div>
        {rows.map((row, index) => (
          <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
            <input aria-label={`Milestone ${index + 1} referrals`} className={cell} inputMode="numeric" value={row.referrals}
              onChange={(e) => setRows((rs) => rs.map((r, i) => (i === index ? { ...r, referrals: e.target.value } : r)))} />
            <input aria-label={`Milestone ${index + 1} reward`} className={cell} inputMode="numeric" value={row.reward}
              onChange={(e) => setRows((rs) => rs.map((r, i) => (i === index ? { ...r, reward: e.target.value } : r)))} />
            <Button size="sm" variant="ghost" disabled={rows.length === 1}
              onClick={() => setRows((rs) => rs.filter((_, i) => i !== index))}>Remove</Button>
          </div>
        ))}
        {issues.length ? <ul className="list-disc pl-5 text-xs text-destructive">{issues.map((m) => <li key={m}>{m}</li>)}</ul> : null}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setRows((rs) => [...rs, { referrals: '', reward: '' }])}>Add milestone</Button>
          <Button
            size="sm"
            disabled={issues.length > 0 || save.isPending}
            onClick={() => save.mutate({ milestones: rows.map((r) => ({ referrals: Number(r.referrals), reward: Number(r.reward) })) })}
          >
            {save.isPending ? 'Saving…' : 'Save milestones'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Current: {settings.milestones.map((m) => `${m.referrals} → ${formatInr(m.reward)}`).join(' · ')}
        </p>
      </CardContent>
    </Card>
  );
}

function SuccessConditionsCard({ settings }: { settings: ReferralSettings }) {
  const [conditions, setConditions] = useState<ReferralSuccessConditions>(settings.successConditions);
  useEffect(() => setConditions(settings.successConditions), [settings.successConditions]);
  const save = useSaveSettings('Success conditions saved');
  const noneSelected = !conditions.kycApproved && !conditions.fundsDisbursed && !conditions.firstEmiPaid;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">When a referral is successful</CardTitle>
        <CardDescription>
          A referral earns a reward only after the friend signs up with the customer’s code and meets every condition ticked
          below. Banned, suspended or deleted accounts never qualify.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {CONDITION_LABELS.map(({ key, label, hint }) => (
          <label key={key} className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={conditions[key]}
              onChange={(e) => setConditions((c) => ({ ...c, [key]: e.target.checked }))}
            />
            <span>
              <span className="font-medium">{label}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
        {noneSelected ? (
          <p className="text-xs text-amber-700">
            With nothing ticked, every sign-up with a referral code becomes eligible for a reward.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Already-credited referrals are not affected. These conditions are for rewards only; funds limits count a referral once the
          friend’s KYC is approved.
        </p>
        <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ successConditions: conditions })}>
          {save.isPending ? 'Saving…' : 'Save conditions'}
        </Button>
      </CardContent>
    </Card>
  );
}
