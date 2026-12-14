'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { AdminMembershipReward } from '@/lib/admin-api-client';
import { formatDateTime } from '@/lib/format';

const STATUSES = ['PENDING', 'APPROVED', 'ON_HOLD', 'PAID', 'REVERSED', 'REJECTED'] as const;
type Status = (typeof STATUSES)[number];

const STATUS_TONE: Record<Status, string> = {
  PENDING: 'bg-yellow-100 text-yellow-900',
  APPROVED: 'bg-blue-100 text-blue-900',
  ON_HOLD: 'bg-orange-100 text-orange-900',
  PAID: 'bg-green-100 text-green-900',
  REVERSED: 'bg-red-100 text-red-900',
  REJECTED: 'bg-gray-200 text-gray-700',
};

export default function AdminMembershipRewardsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>('PENDING');
  const [actionError, setActionError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['admin', 'membership', 'rewards', status],
    queryFn: () => requireAdminApi(adminApiClient.membershipRewards(status)),
  });

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ['admin', 'membership', 'rewards'] });

  const approve = useMutation({
    mutationFn: (id: string) => requireAdminApi(adminApiClient.membershipRewardApprove(id)),
    onSuccess: () => {
      setActionError(null);
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Approve failed'),
  });

  const markPaid = useMutation({
    mutationFn: (id: string) => requireAdminApi(adminApiClient.membershipRewardMarkPaid(id)),
    onSuccess: () => {
      setActionError(null);
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Mark-paid failed'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Membership rewards"
        description="Rewards generated when a referred customer’s membership is approved. Approve, then mark-paid once transferred."
      />

      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Filter:</span>
        {STATUSES.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={status === s ? 'default' : 'outline'}
            onClick={() => setStatus(s)}
          >
            {s}
          </Button>
        ))}
      </div>

      {list.isLoading && <Skeleton className="h-64 w-full" />}
      {list.isError && (
        <ErrorState message="Unable to load rewards." onRetry={() => void list.refetch()} />
      )}

      {list.data && (
        <section className="portal-card overflow-x-auto p-0">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Referrer</th>
                <th className="px-3 py-3">Referee</th>
                <th className="px-3 py-3">Amount</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((r: AdminMembershipReward) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="px-3 py-3 text-xs">{formatDateTime(r.createdAt)}</td>
                  <td className="px-3 py-3">
                    {r.referrer.firstName} {r.referrer.lastName}
                    <div className="text-xs text-muted-foreground">{r.referrer.email}</div>
                  </td>
                  <td className="px-3 py-3">
                    {r.referee.firstName} {r.referee.lastName.charAt(0)}.
                  </td>
                  <td className="px-3 py-3 font-semibold">₹{r.rewardAmount}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_TONE[r.status as Status]}`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex gap-2">
                      {r.status === 'PENDING' && (
                        <Button
                          size="sm"
                          disabled={approve.isPending}
                          onClick={() => approve.mutate(r.id)}
                        >
                          Approve
                        </Button>
                      )}
                      {r.status === 'APPROVED' && (
                        <Button
                          size="sm"
                          disabled={markPaid.isPending}
                          onClick={() => markPaid.mutate(r.id)}
                        >
                          Mark paid
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {list.data.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No rewards with status {status}.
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
