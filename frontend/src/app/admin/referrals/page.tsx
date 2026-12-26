'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@rupayaid/ui';
import { Badge, statusTone } from '@/components/ui/badge';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { AdminReferral, ReferralCreditEligibility } from '@/lib/admin-api-client';
import { formatDateTime, formatInr } from '@/lib/format';

const STATUSES = ['PENDING', 'CONTACTED', 'CONVERTED', 'REJECTED'];

export default function AdminReferralsPage() {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['admin', 'referrals', status, submittedSearch, page],
    queryFn: () => requireAdminApi(adminApiClient.referralList({ page, status, search: submittedSearch })),
  });
  return <div className="space-y-6">
    <PageHeader title="Referral Management" description="Review customer-submitted referrals and record follow-up outcomes." />
    <EligibleToCreditPanel />
    <p className="text-sm text-muted-foreground">Reward amounts, milestones and success conditions are set in <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/admin/referral-settings">Referral settings</Link>.</p>
    <form className="flex flex-col gap-3 sm:flex-row" onSubmit={event => {
      event.preventDefault(); setSubmittedSearch(search.trim()); setPage(1);
    }}>
      <select aria-label="Filter by status" className="h-10 rounded-xl border bg-card px-3 text-sm" value={status}
        onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">All statuses</option>{STATUSES.map(value => <option key={value}>{value}</option>)}
      </select>
      <Input aria-label="Search referrals" placeholder="Referred person's name or mobile number" value={search} maxLength={100} onChange={event => setSearch(event.target.value)} />
      <Button type="submit" variant="outline">Search</Button>
    </form>
    <p className="text-sm text-muted-foreground">Consent is attested by the referring customer. Confirm the person is willing to continue when contacting them; record REJECTED if they decline. No automated calls or messages are sent.</p>
    {query.isLoading && <Skeleton className="h-64 w-full" />}
    {query.isError && <ErrorState message="Unable to load referrals." onRetry={() => void query.refetch()} />}
    {query.data?.data.length === 0 && <EmptyState title="No referrals" description="No referrals match your search." />}
    {!!query.data?.data.length && <div className="portal-card overflow-x-auto">
      <table className="w-full min-w-[1200px] text-left text-sm">
        <thead className="border-b bg-muted/50"><tr>{['Referred person', 'Referring customer', 'Submitted', 'Consent attestation', 'Status', 'Update status', 'Reward'].map(label => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead>
        <tbody>{query.data.data.map(row => <ReferralRow key={`${row.id}-${row.status}`} row={row} />)}</tbody>
      </table>
    </div>}
    {query.data && <div className="flex items-center justify-between gap-3">
      <Button variant="outline" disabled={page <= 1 || query.isFetching} onClick={() => setPage(page - 1)}>Previous</Button>
      <span className="text-sm">{query.data.total} referrals · Page {page} of {Math.max(1, query.data.totalPages)}</span>
      <Button variant="outline" disabled={page >= query.data.totalPages || query.isFetching} onClick={() => setPage(page + 1)}>Next</Button>
    </div>}
  </div>;
}

function ReferralRow({ row }: { row: AdminReferral }) {
  const [status, setStatus] = useState(row.status);
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => requireAdminApi(adminApiClient.updateReferralStatus(row.id, status)),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['admin', 'referrals'] }),
  });
  return <tr className="border-b align-top last:border-0">
    <td className="px-4 py-3"><p className="font-medium">{row.referredName}</p><p>{row.referredPhone}</p></td>
    <td className="px-4 py-3"><p>{row.referrer.firstName} {row.referrer.lastName}</p><p className="text-xs text-muted-foreground">{row.referrer.email}</p><p className="text-xs">{row.code}</p></td>
    <td className="px-4 py-3">{formatDateTime(row.createdAt)}</td>
    <td className="px-4 py-3"><p>{formatDateTime(row.consentAttestedAt)}</p><p className="text-xs text-muted-foreground">{row.consentVersion}</p></td>
    <td className="px-4 py-3"><Badge tone={statusTone(row.status)}>{row.status}</Badge></td>
    <td className="space-y-2 px-4 py-3">
      <select aria-label={`Status for ${row.referredName}`} className="h-9 rounded-lg border bg-card px-2" disabled={mutation.isPending} value={status} onChange={event => setStatus(event.target.value)}>
        {STATUSES.map(value => <option key={value}>{value}</option>)}
      </select>
      <Button className="ml-2" size="sm" disabled={mutation.isPending || status === row.status} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Saving…' : 'Save'}</Button>
      {mutation.isError && <p role="alert" className="text-xs text-destructive">{mutation.error.message}</p>}
    </td>
    <td className="px-4 py-3">
      <ReferralCreditCell referralId={row.id} status={row.status} />
    </td>
  </tr>;
}

function ReferralCreditCell({ referralId, status }: { referralId: string; status: string }) {
  const [open, setOpen] = useState(false);
  if (status === 'CONVERTED') {
    return <span className="text-xs text-emerald-700">Credited</span>;
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Credit…</Button>
      {open ? <CreditDialog referralId={referralId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CreditDialog({ referralId, onClose }: { referralId: string; onClose: () => void }) {
  const cache = useQueryClient();
  const { toast } = useToast();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const preview = useQuery<ReferralCreditEligibility>({
    queryKey: ['admin', 'referrals', 'credit', referralId],
    queryFn: () => requireAdminApi(adminApiClient.referralCreditPreview(referralId)),
  });
  const suggested = preview.data?.suggestedReward;
  useEffect(() => {
    if (suggested) setAmount((current) => current || String(suggested));
  }, [suggested]);
  const commit = useMutation({
    mutationFn: () =>
      requireAdminApi(
        adminApiClient.referralCreditCommit({
          referralId,
          rewardAmount: amount,
          note: note.trim() || undefined,
        }),
      ),
    onSuccess: async () => {
      toast({ title: 'Referral reward credited' });
      await cache.invalidateQueries({ queryKey: ['admin', 'referrals'] });
      onClose();
    },
    onError: (error) =>
      toast({
        title: 'Unable to credit reward',
        description: error instanceof Error ? error.message : undefined,
        variant: 'destructive',
      }),
  });

  const data = preview.data;
  const canCommit =
    !!data?.eligible && Number.isFinite(Number(amount)) && Number(amount) > 0 && !commit.isPending;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4">
      <div className="w-full max-w-lg rounded-xl border bg-card p-5 shadow-xl">
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h3 className="text-lg font-semibold">Credit referral reward</h3>
            <p className="text-xs text-muted-foreground">
              Eligibility is checked server-side against KYC, disbursement and first EMI.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
        </div>
        {preview.isLoading ? (
          <Skeleton className="h-28 w-full" />
        ) : preview.isError || !data ? (
          <p className="text-sm text-destructive">Unable to load eligibility.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-3 gap-2">
              <CheckTile label="KYC approved" ok={data.checks.kycApproved} />
              <CheckTile label="Disbursed" ok={data.checks.hasDisbursement} />
              <CheckTile label="First EMI paid" ok={data.checks.hasFirstEmiPaid} />
            </div>
            {data.referrer ? (
              <p className="text-muted-foreground">
                Referrer: <span className="text-foreground">{[data.referrer.firstName, data.referrer.lastName].filter(Boolean).join(' ') || data.referrer.email}</span>
              </p>
            ) : null}
            {!data.eligible ? (
              <p className="rounded-md bg-amber-50 p-2 text-amber-900">
                {data.alreadyCredited ? 'Already credited.' : data.reason || 'Not eligible yet.'}
              </p>
            ) : null}
            <div className="space-y-2">
              <label htmlFor="rewardAmount" className="text-xs font-medium">Reward amount (₹)</label>
              <Input
                id="rewardAmount"
                value={amount}
                disabled={!data.eligible}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="e.g. 500"
              />
              <label htmlFor="rewardNote" className="text-xs font-medium">Note (optional)</label>
              <Input
                id="rewardNote"
                value={note}
                disabled={!data.eligible}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Internal note"
              />
              {Number(amount) > 0 ? (
                <p className="text-xs text-muted-foreground">
                  You will credit <span className="font-semibold text-foreground">{formatInr(amount)}</span> to the referrer.
                </p>
              ) : null}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
              <Button size="sm" disabled={!canCommit} onClick={() => commit.mutate()}>
                {commit.isPending ? 'Crediting…' : 'Credit reward'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function EligibleToCreditPanel() {
  const query = useQuery({
    queryKey: ['admin', 'referrals', 'credit', 'pending'],
    queryFn: () => requireAdminApi(adminApiClient.referralCreditPending(10)),
    staleTime: 30_000,
  });
  const [openId, setOpenId] = useState<string | null>(null);

  if (query.isLoading) {
    return <Skeleton className="h-32 w-full" />;
  }
  if (query.isError) return null;
  const rows = query.data || [];

  return (
    <div className="portal-card p-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Ready to credit</h2>
        <span className="text-xs text-muted-foreground">
          Referees who completed KYC, disbursement and first EMI payment.
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No referrals waiting to be credited.</p>
      ) : (
        <ul className="divide-y">
          {rows.map((row) => {
            const referrerName = [row.referrer?.firstName, row.referrer?.lastName].filter(Boolean).join(' ') || row.referrer?.email || 'Referrer';
            const refereeName = [row.referee?.firstName, row.referee?.lastName].filter(Boolean).join(' ') || row.referee?.email || 'Referee';
            return (
              <li key={row.referralId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm">
                  <p className="font-medium">{referrerName} <span className="text-muted-foreground">referred</span> {refereeName}</p>
                  <p className="text-xs text-muted-foreground">{row.code} · created {formatDateTime(row.createdAt)}</p>
                </div>
                <Button size="sm" onClick={() => setOpenId(row.referralId)}>Credit…</Button>
              </li>
            );
          })}
        </ul>
      )}
      {openId ? <CreditDialog referralId={openId} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

function CheckTile({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className={`rounded-md border p-2 text-xs ${ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-muted bg-muted/30 text-muted-foreground'}`}>
      <p className="font-medium">{ok ? '✓' : '○'} {label}</p>
    </div>
  );
}

