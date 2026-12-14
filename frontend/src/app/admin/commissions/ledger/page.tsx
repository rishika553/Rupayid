'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { AdminCommissionEntry } from '@/lib/admin-api-client';
import { formatDateTime } from '@/lib/format';

const STATUSES = ['ACCRUED', 'APPROVED', 'ON_HOLD', 'PAID', 'REVERSED', 'FAILED'] as const;
type Status = (typeof STATUSES)[number];

const STATUS_TONE: Record<Status, string> = {
  ACCRUED: 'bg-yellow-100 text-yellow-900',
  APPROVED: 'bg-blue-100 text-blue-900',
  ON_HOLD: 'bg-orange-100 text-orange-900',
  PAID: 'bg-green-100 text-green-900',
  REVERSED: 'bg-red-100 text-red-900',
  FAILED: 'bg-gray-200 text-gray-700',
};

export default function AdminCommissionLedgerPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status | ''>('');
  const [offset, setOffset] = useState(0);
  const limit = 50;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [holdReason, setHoldReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const ledger = useQuery({
    queryKey: ['admin', 'commissions', 'ledger', status, offset],
    queryFn: () =>
      requireAdminApi(
        adminApiClient.commissionLedger({ status: status || undefined, limit, offset }),
      ),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['admin', 'commissions'] });

  const approve = useMutation({
    mutationFn: (id: string) => requireAdminApi(adminApiClient.commissionApprove(id)),
    onSuccess: () => {
      setActionError(null);
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Approve failed'),
  });
  const hold = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      requireAdminApi(adminApiClient.commissionHold(id, reason)),
    onSuccess: () => {
      setActionError(null);
      setHoldReason('');
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Hold failed'),
  });
  const release = useMutation({
    mutationFn: (id: string) => requireAdminApi(adminApiClient.commissionRelease(id)),
    onSuccess: () => {
      setActionError(null);
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Release failed'),
  });
  const buildPayout = useMutation({
    mutationFn: (ids: string[]) =>
      requireAdminApi(adminApiClient.commissionBuildPayout({ commissionEntryIds: ids })),
    onSuccess: () => {
      setSelected(new Set());
      setActionError(null);
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Payout build failed'),
  });

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const rows = ledger.data?.rows ?? [];
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const singleReferrer =
    selectedRows.length > 0 && new Set(selectedRows.map((r) => r.referrerId)).size === 1;
  const allApproved = selectedRows.every((r) => r.payoutStatus === 'APPROVED');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commission ledger"
        description="Approve, hold, release accrued commission entries; build payout batches from APPROVED rows."
      />

      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by status"
          className="h-10 rounded-xl border bg-card px-3 text-sm"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as Status | '');
            setOffset(0);
          }}
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {ledger.data && (
          <span className="text-xs text-muted-foreground">
            {ledger.data.total} entries · {selected.size} selected
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Input
            aria-label="Hold reason"
            placeholder="Hold reason"
            value={holdReason}
            onChange={(e) => setHoldReason(e.target.value)}
            className="w-56"
          />
          <Button
            variant="outline"
            disabled={buildPayout.isPending || !singleReferrer || !allApproved || selectedRows.length === 0}
            onClick={() => buildPayout.mutate(Array.from(selected))}
            title={
              !singleReferrer
                ? 'Batch must be a single referrer'
                : !allApproved
                  ? 'Only APPROVED entries can be batched'
                  : ''
            }
          >
            Build payout from selected ({selected.size})
          </Button>
        </div>
      </div>

      {ledger.isLoading && <Skeleton className="h-64 w-full" />}
      {ledger.isError && (
        <ErrorState message="Unable to load entries." onRetry={() => void ledger.refetch()} />
      )}

      {ledger.data && (
        <section className="portal-card overflow-x-auto p-0">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-3 py-3"></th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Referrer</th>
                <th className="px-3 py-3">Referee</th>
                <th className="px-3 py-3">Interest</th>
                <th className="px-3 py-3">%</th>
                <th className="px-3 py-3">Commission</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row: AdminCommissionEntry) => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      checked={selected.has(row.id)}
                      onChange={() => toggle(row.id)}
                      aria-label={`Select entry ${row.id}`}
                      disabled={row.payoutStatus !== 'APPROVED'}
                    />
                  </td>
                  <td className="px-3 py-3 text-xs">{formatDateTime(row.transactionDate)}</td>
                  <td className="px-3 py-3">
                    {row.referrer.firstName} {row.referrer.lastName}
                    <div className="text-xs text-muted-foreground">{row.referrer.email}</div>
                  </td>
                  <td className="px-3 py-3">
                    {row.referee.firstName} {row.referee.lastName.charAt(0)}.
                  </td>
                  <td className="px-3 py-3">₹{row.interestInThisEvent}</td>
                  <td className="px-3 py-3">{(row.percentBpsApplied / 100).toFixed(2)}%</td>
                  <td className="px-3 py-3 font-semibold">₹{row.commissionEarned}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_TONE[row.payoutStatus]}`}>
                      {row.payoutStatus}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex gap-2">
                      {row.payoutStatus === 'ACCRUED' && (
                        <Button
                          size="sm"
                          disabled={approve.isPending}
                          onClick={() => approve.mutate(row.id)}
                        >
                          Approve
                        </Button>
                      )}
                      {(row.payoutStatus === 'ACCRUED' || row.payoutStatus === 'APPROVED') && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={hold.isPending || !holdReason.trim()}
                          onClick={() =>
                            hold.mutate({ id: row.id, reason: holdReason.trim() })
                          }
                        >
                          Hold
                        </Button>
                      )}
                      {row.payoutStatus === 'ON_HOLD' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={release.isPending}
                          onClick={() => release.mutate(row.id)}
                        >
                          Release
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No entries match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {ledger.data.total > limit && (
            <div className="flex items-center justify-between border-t px-4 py-2 text-sm">
              <Button
                size="sm"
                variant="outline"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - limit))}
              >
                Previous
              </Button>
              <span>
                {offset + 1}–{Math.min(offset + rows.length, ledger.data.total)} of{' '}
                {ledger.data.total}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={offset + rows.length >= ledger.data.total}
                onClick={() => setOffset(offset + limit)}
              >
                Next
              </Button>
            </div>
          )}
        </section>
      )}

      {actionError && <p className="text-sm text-destructive">{actionError}</p>}
    </div>
  );
}
