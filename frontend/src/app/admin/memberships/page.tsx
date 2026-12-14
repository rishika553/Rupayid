'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { AdminMembershipEnrollment } from '@/lib/admin-api-client';
import { formatDateTime } from '@/lib/format';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
type Status = (typeof STATUSES)[number];

const STATUS_TONE: Record<Status, string> = {
  PENDING: 'bg-yellow-100 text-yellow-900',
  APPROVED: 'bg-green-100 text-green-900',
  REJECTED: 'bg-red-100 text-red-900',
};

export default function AdminMembershipsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>('PENDING');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const phase = useQuery({
    queryKey: ['admin', 'membership', 'phase'],
    queryFn: () => requireAdminApi(adminApiClient.membershipPhase()),
  });
  const enrollments = useQuery({
    queryKey: ['admin', 'membership', 'enrollments', status],
    queryFn: () => requireAdminApi(adminApiClient.membershipEnrollments(status)),
  });

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ['admin', 'membership'] });

  const approve = useMutation({
    mutationFn: (id: string) => requireAdminApi(adminApiClient.membershipApprove(id)),
    onSuccess: () => {
      setActionError(null);
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Approve failed'),
  });
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      requireAdminApi(adminApiClient.membershipReject(id, reason)),
    onSuccess: () => {
      setActionError(null);
      void invalidate();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Reject failed'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Memberships"
        description="Phase 1 enrollments are free (first-100); Phase 2 enrollments require ₹365. Approval triggers the referrer reward."
      />

      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href="/admin/memberships/rewards">Rewards</Link>
        </Button>
      </div>

      {phase.data && (
        <section className="portal-card p-4">
          <h2 className="mb-2 text-sm font-semibold uppercase text-muted-foreground">
            Current phase
          </h2>
          {phase.data.current ? (
            <p>
              <span className="font-semibold">{phase.data.current.phase}</span>
              {phase.data.current.thresholdCustomers && (
                <span className="ml-2 text-sm text-muted-foreground">
                  · {phase.data.phase1ApprovedCount}/{phase.data.current.thresholdCustomers}{' '}
                  approved
                </span>
              )}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">No active phase.</p>
          )}
        </section>
      )}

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

      {enrollments.isLoading && <Skeleton className="h-64 w-full" />}
      {enrollments.isError && (
        <ErrorState
          message="Unable to load enrollments."
          onRetry={() => void enrollments.refetch()}
        />
      )}

      {enrollments.data && (
        <section className="portal-card overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-3 py-3">Submitted</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Phase</th>
                <th className="px-3 py-3">Fee</th>
                <th className="px-3 py-3">Payment</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {enrollments.data.map((e: AdminMembershipEnrollment) => (
                <tr key={e.id} className="border-b last:border-0">
                  <td className="px-3 py-3 text-xs">{formatDateTime(e.createdAt)}</td>
                  <td className="px-3 py-3">
                    {e.user.firstName} {e.user.lastName}
                    <div className="text-xs text-muted-foreground">{e.user.email}</div>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs">
                    {e.phase}
                    {e.phase1Sequence !== null && (
                      <span className="ml-1 text-muted-foreground">#{e.phase1Sequence}</span>
                    )}
                  </td>
                  <td className="px-3 py-3">₹{e.enrollmentFee}</td>
                  <td className="px-3 py-3 text-xs">
                    {e.payment ? `${e.payment.status} · ₹${e.payment.amount}` : '—'}
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${STATUS_TONE[e.verificationStatus as Status]}`}
                    >
                      {e.verificationStatus}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    {e.verificationStatus === 'PENDING' && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          disabled={approve.isPending}
                          onClick={() => approve.mutate(e.id)}
                        >
                          Approve
                        </Button>
                        <Input
                          aria-label={`Reject reason for ${e.id}`}
                          placeholder="Reason"
                          value={rejectReasons[e.id] ?? ''}
                          onChange={(ev) =>
                            setRejectReasons({ ...rejectReasons, [e.id]: ev.target.value })
                          }
                          className="w-40"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={reject.isPending || !(rejectReasons[e.id] ?? '').trim()}
                          onClick={() =>
                            reject.mutate({
                              id: e.id,
                              reason: (rejectReasons[e.id] ?? '').trim(),
                            })
                          }
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {enrollments.data.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No enrollments with status {status}.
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
