'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useCommissionLedger,
  useCommissionPayouts,
  useCommissionSummary,
} from '@/hooks/use-customer-data';

const STATUS_TONE: Record<string, string> = {
  ACCRUED: 'bg-yellow-100 text-yellow-900',
  APPROVED: 'bg-blue-100 text-blue-900',
  ON_HOLD: 'bg-orange-100 text-orange-900',
  PAID: 'bg-green-100 text-green-900',
  REVERSED: 'bg-red-100 text-red-900',
  FAILED: 'bg-gray-200 text-gray-700',
};

export default function CustomerEarningsPage() {
  const [offset, setOffset] = useState(0);
  const summary = useCommissionSummary();
  const ledger = useCommissionLedger({ limit: 25, offset });
  const payouts = useCommissionPayouts();

  return (
    <div className="space-y-6">
      <PageHeader
        title="My earnings"
        description="Commission from interest paid on loans by customers you referred."
      />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href="/referral">My referrals</Link>
        </Button>
      </div>

      {summary.isLoading && <Skeleton className="h-40 w-full" />}
      {summary.isError && (
        <ErrorState message="Unable to load your earnings." onRetry={() => void summary.refetch()} />
      )}

      {summary.data && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Paid to you" value={`₹${summary.data.totals.paid}`} sub={`${summary.data.counts.paid} payouts`} />
            <StatCard label="Approved" value={`₹${summary.data.totals.approved}`} sub={`${summary.data.counts.approved} entries`} />
            <StatCard label="Accrued" value={`₹${summary.data.totals.accrued}`} sub={`${summary.data.counts.accrued} entries`} />
            <StatCard label="On hold" value={`₹${summary.data.totals.onHold}`} sub={`${summary.data.counts.onHold} entries`} />
          </section>

          <section className="portal-card p-4">
            <h2 className="mb-2 text-sm font-semibold uppercase text-muted-foreground">
              Your tier
            </h2>
            <p>
              <span className="font-semibold">{summary.data.tier.label}</span> · {summary.data.qualifyingReferrals} qualifying referral
              {summary.data.qualifyingReferrals === 1 ? '' : 's'}.
            </p>
            {summary.data.currentSlab && (
              <p className="text-sm text-muted-foreground">
                You earn {(summary.data.currentSlab.percentBps / 100).toFixed(2)}% of interest collected from
                each referred customer.
              </p>
            )}
            {summary.data.nextSlab && (
              <p className="mt-2 text-sm">
                Refer <span className="font-semibold">{summary.data.nextSlab.referralsToUnlock}</span> more to
                unlock {(summary.data.nextSlab.percentBps / 100).toFixed(2)}%.
              </p>
            )}
          </section>
        </>
      )}

      <section className="portal-card overflow-x-auto p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-sm font-semibold uppercase text-muted-foreground">Earnings history</h2>
          {ledger.data && (
            <span className="text-xs text-muted-foreground">{ledger.data.total} entries</span>
          )}
        </div>
        {ledger.isLoading && <Skeleton className="h-48 w-full" />}
        {ledger.isError && (
          <ErrorState message="Unable to load entries." onRetry={() => void ledger.refetch()} />
        )}
        {ledger.data && ledger.data.rows.length > 0 && (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Referred</th>
                <th className="px-4 py-3">Interest</th>
                <th className="px-4 py-3">%</th>
                <th className="px-4 py-3">You earned</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {ledger.data.rows.map((row) => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="px-4 py-3 text-xs">
                    {new Date(row.transactionDate).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">{row.refereeMasked ?? '—'}</td>
                  <td className="px-4 py-3">₹{row.interestInThisEvent}</td>
                  <td className="px-4 py-3">{row.percentApplied}%</td>
                  <td className="px-4 py-3 font-semibold">₹{row.commissionEarned}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_TONE[row.payoutStatus] ?? ''}`}>
                      {row.payoutStatus}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {ledger.data && ledger.data.rows.length === 0 && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            No earnings yet. You earn when a referred customer pays their EMI.
          </p>
        )}
        {ledger.data && ledger.data.total > ledger.data.limit && (
          <div className="flex items-center justify-between border-t px-4 py-2 text-sm">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - ledger.data.limit))}
            >
              Previous
            </Button>
            <span>
              Showing {offset + 1}–{Math.min(offset + ledger.data.rows.length, ledger.data.total)} of{' '}
              {ledger.data.total}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + ledger.data.rows.length >= ledger.data.total}
              onClick={() => setOffset(offset + ledger.data.limit)}
            >
              Next
            </Button>
          </div>
        )}
      </section>

      <section className="portal-card p-0">
        <h2 className="border-b px-4 py-3 text-sm font-semibold uppercase text-muted-foreground">
          Payouts
        </h2>
        {payouts.isLoading && <Skeleton className="h-24 w-full" />}
        {payouts.data && payouts.data.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">No payouts yet.</p>
        )}
        {payouts.data && payouts.data.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-4 py-3">Initiated</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Reference</th>
              </tr>
            </thead>
            <tbody>
              {payouts.data.map((p) => (
                <tr key={p.id} className="border-b last:border-0">
                  <td className="px-4 py-3 text-xs">
                    {new Date(p.initiatedAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 font-semibold">₹{p.amount}</td>
                  <td className="px-4 py-3">{p.status}</td>
                  <td className="px-4 py-3 text-xs">{p.externalRef ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="portal-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
