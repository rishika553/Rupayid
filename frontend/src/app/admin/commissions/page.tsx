'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';

const STATUS_LABELS: Record<string, string> = {
  ACCRUED: 'Accrued',
  APPROVED: 'Approved',
  ON_HOLD: 'On hold',
  PAID: 'Paid',
  REVERSED: 'Reversed',
  FAILED: 'Failed',
};

export default function AdminCommissionsPage() {
  const dashboard = useQuery({
    queryKey: ['admin', 'commissions', 'dashboard'],
    queryFn: () => requireAdminApi(adminApiClient.commissionDashboard()),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commissions"
        description="Interest-based referral commission program. All amounts in INR."
      />
      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href="/admin/commissions/config">Policy configuration</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/commissions/ledger">Ledger &amp; approvals</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/commissions/payouts">Payouts</Link>
        </Button>
      </div>

      {dashboard.isLoading && <Skeleton className="h-64 w-full" />}
      {dashboard.isError && (
        <ErrorState message="Unable to load dashboard." onRetry={() => void dashboard.refetch()} />
      )}

      {dashboard.data && (
        <>
          <section className="portal-card p-4">
            <h2 className="mb-2 text-sm font-semibold uppercase text-muted-foreground">
              Active Policy
            </h2>
            {dashboard.data.activePolicy ? (
              <p className="text-sm">
                v{dashboard.data.activePolicy.version} · method:{' '}
                <span className="font-mono">{dashboard.data.activePolicy.method}</span> · formula:{' '}
                <span className="font-mono">{dashboard.data.activePolicy.combineFormula}</span>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                No active policy. Publish a draft from{' '}
                <Link className="underline" href="/admin/commissions/config">
                  configuration
                </Link>
                .
              </p>
            )}
          </section>

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total entries" value={String(dashboard.data.totals.count)} />
            <StatCard label="Total earned" value={`₹${dashboard.data.totals.totalEarned}`} />
            {dashboard.data.byStatus.slice(0, 2).map((row) => (
              <StatCard
                key={row.status}
                label={STATUS_LABELS[row.status] ?? row.status}
                value={`₹${row.total}`}
                sub={`${row.count} entries`}
              />
            ))}
          </section>

          <section className="portal-card p-4">
            <h2 className="mb-3 text-sm font-semibold uppercase text-muted-foreground">
              By status
            </h2>
            <table className="w-full text-sm">
              <thead className="border-b text-left">
                <tr>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Count</th>
                  <th className="px-2 py-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.data.byStatus.map((row) => (
                  <tr key={row.status} className="border-b last:border-0">
                    <td className="px-2 py-2">{STATUS_LABELS[row.status] ?? row.status}</td>
                    <td className="px-2 py-2">{row.count}</td>
                    <td className="px-2 py-2">₹{row.total}</td>
                  </tr>
                ))}
                {dashboard.data.byStatus.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-2 py-4 text-center text-muted-foreground">
                      No commission activity yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        </>
      )}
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
