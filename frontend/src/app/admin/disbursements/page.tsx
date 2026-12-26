'use client';

import { useState } from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@rupayaid/ui';
import { Badge, statusTone } from '@/components/ui/badge';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import { formatDateTime, formatInr, statusLabel } from '@/lib/format';

type FinalStep = { id: string; status: 'SUCCESS' | 'FAILED'; label: string; amount: string | number };

export default function AdminDisbursementsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [reference, setReference] = useState<Record<string, string>>({});

  const [confirming, setConfirming] = useState<FinalStep | null>(null);

  const query = useQuery({
    queryKey: ['admin', 'disbursements'],
    queryFn: () => requireAdminApi(adminApiClient.disbursementList()),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status, providerReference }: { id: string; status: string; providerReference?: string }) =>
      requireAdminApi(adminApiClient.disbursementStatus(id, status, providerReference)),
    onSuccess: async () => {
      setConfirming(null);
      toast({ title: 'Disbursement updated' });
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (error) =>
      toast({
        title: 'Unable to update disbursement',
        description: error instanceof Error ? error.message : undefined,
        variant: 'destructive',
      }),
  });

  if (query.isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }
  if (query.isError) {
    return <ErrorState message="Unable to load disbursements." onRetry={() => void query.refetch()} />;
  }

  const rows = query.data || [];

  return (
    <div className="space-y-6">
      <PageHeader title="Disbursements" description="Mark payouts as processing, sent, or failed." />
      {rows.length === 0 ? (
        <EmptyState
          title="No disbursements yet"
          description="Start a payout from an approved loan."
          actionHref="/admin/loans"
          actionLabel="Open funds"
        />
      ) : (
        <div className="portal-card overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Application</th>
                <th className="px-4 py-3 font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium">Update</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="px-4 py-3">
                    <Link className="underline-offset-4 hover:underline" href={`/admin/loans/${row.loanApplicationId}`}>
                      {row.applicationNumber || row.loanApplicationId}
                    </Link>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatInr(row.amount)}</td>
                  <td className="px-4 py-3">{row.method}</td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(row.createdAt)}</td>
                  <td className="px-4 py-3">
                    {['PENDING', 'PROCESSING'].includes(row.status) ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          className="h-9 w-36 rounded-md border bg-background px-2 text-xs"
                          placeholder="Bank ref"
                          value={reference[row.id] || ''}
                          onChange={(event) => setReference((current) => ({ ...current, [row.id]: event.target.value }))}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updateStatus.isPending}
                          onClick={() => updateStatus.mutate({ id: row.id, status: 'PROCESSING' })}
                        >
                          Processing
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={updateStatus.isPending}
                          onClick={() =>
                            setConfirming({
                              id: row.id,
                              status: 'SUCCESS',
                              label: row.applicationNumber || row.loanApplicationId,
                              amount: row.amount,
                            })
                          }
                        >
                          Sent
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updateStatus.isPending}
                          onClick={() =>
                            setConfirming({
                              id: row.id,
                              status: 'FAILED',
                              label: row.applicationNumber || row.loanApplicationId,
                              amount: row.amount,
                            })
                          }
                        >
                          Failed
                        </Button>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">{row.providerReference || '—'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog.Root open={Boolean(confirming)} onOpenChange={(open) => !open && !updateStatus.isPending && setConfirming(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content className="portal-root fixed left-1/2 top-1/2 z-50 min-h-0 w-[min(100%-2rem,28rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border bg-card p-6 shadow-lg">
            <Dialog.Title className="text-lg font-semibold">
              {confirming?.status === 'SUCCESS' ? 'Mark this payout as sent?' : 'Mark this payout as failed?'}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-muted-foreground">
              {confirming ? `${confirming.label} · ${formatInr(confirming.amount)}. ` : ''}
              {confirming?.status === 'SUCCESS'
                ? 'The customer is told that the money was sent, and repayments begin. Check that the bank shows the transfer.'
                : 'A new payout can then be started. Check with the bank that the money did not leave the account.'}
            </Dialog.Description>
            {confirming?.status === 'SUCCESS' ? (
              <p className="mt-3 text-sm">Bank reference: {reference[confirming.id]?.trim() || 'not entered'}</p>
            ) : null}
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" disabled={updateStatus.isPending} onClick={() => setConfirming(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={updateStatus.isPending}
                onClick={() =>
                  confirming &&
                  updateStatus.mutate({
                    id: confirming.id,
                    status: confirming.status,
                    providerReference: reference[confirming.id]?.trim() || undefined,
                  })
                }
              >
                {updateStatus.isPending ? 'Saving…' : confirming?.status === 'SUCCESS' ? 'Yes, it was sent' : 'Yes, it failed'}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
