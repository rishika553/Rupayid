'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { AdminCommissionPayout } from '@/lib/admin-api-client';
import { formatDateTime } from '@/lib/format';

const STATUS_TONE: Record<AdminCommissionPayout['status'], string> = {
  PENDING: 'bg-yellow-100 text-yellow-900',
  PROCESSING: 'bg-blue-100 text-blue-900',
  PAID: 'bg-green-100 text-green-900',
  FAILED: 'bg-red-100 text-red-900',
  CANCELLED: 'bg-gray-200 text-gray-700',
};

export default function AdminCommissionPayoutsPage() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['admin', 'commissions', 'payouts'],
    queryFn: () => requireAdminApi(adminApiClient.commissionPayouts()),
  });
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const markPaid = useMutation({
    mutationFn: ({ id, ref }: { id: string; ref: string }) =>
      requireAdminApi(adminApiClient.commissionMarkPayoutPaid(id, { externalRef: ref || undefined })),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'commissions'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Mark-paid failed'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commission payouts"
        description="Manual mark-paid. Record the UTR / external transfer reference once the money has moved."
      />

      {list.isLoading && <Skeleton className="h-64 w-full" />}
      {list.isError && (
        <ErrorState message="Unable to load payouts." onRetry={() => void list.refetch()} />
      )}

      {list.data && (
        <section className="portal-card overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-3 py-3">Initiated</th>
                <th className="px-3 py-3">Referrer</th>
                <th className="px-3 py-3">Entries</th>
                <th className="px-3 py-3">Amount</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">External ref</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id} className="border-b last:border-0">
                  <td className="px-3 py-3 text-xs">{formatDateTime(p.initiatedAt)}</td>
                  <td className="px-3 py-3">
                    {p.referrer.firstName} {p.referrer.lastName}
                    <div className="text-xs text-muted-foreground">{p.referrer.email}</div>
                  </td>
                  <td className="px-3 py-3">{p.entries.length}</td>
                  <td className="px-3 py-3 font-semibold">₹{p.amount}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_TONE[p.status]}`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {p.externalRef ?? (
                      <Input
                        aria-label={`External reference for ${p.id}`}
                        placeholder="UTR / txn id"
                        value={refs[p.id] ?? ''}
                        onChange={(e) => setRefs({ ...refs, [p.id]: e.target.value })}
                        className="w-40"
                      />
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {p.status === 'PENDING' && (
                      <Button
                        size="sm"
                        disabled={markPaid.isPending}
                        onClick={() =>
                          markPaid.mutate({ id: p.id, ref: refs[p.id] ?? '' })
                        }
                      >
                        Mark paid
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {list.data.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No payouts yet. Build one from the ledger.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {actionError && <p className="text-sm text-destructive">{actionError}</p>}
    </div>
  );
}
