'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@rupayaid/ui';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type {
  AdminCommissionPolicy,
  CommissionPolicyDraftInput,
} from '@/lib/admin-api-client';
import { formatDateTime } from '@/lib/format';

const STATUS_TONE: Record<AdminCommissionPolicy['status'], string> = {
  DRAFT: 'bg-yellow-100 text-yellow-900',
  ACTIVE: 'bg-green-100 text-green-900',
  RETIRED: 'bg-gray-200 text-gray-700',
};

export default function AdminCommissionConfigPage() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['admin', 'commissions', 'config'],
    queryFn: () => requireAdminApi(adminApiClient.commissionPolicyList()),
  });
  const [notes, setNotes] = useState('');
  const [publishError, setPublishError] = useState<string | null>(null);

  const createDraft = useMutation({
    mutationFn: (body: CommissionPolicyDraftInput) =>
      requireAdminApi(adminApiClient.commissionPolicyCreateDraft(body)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'commissions', 'config'] });
      setNotes('');
    },
  });

  const publish = useMutation({
    mutationFn: (id: string) => requireAdminApi(adminApiClient.commissionPolicyPublish(id)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'commissions'] });
      setPublishError(null);
    },
    onError: (err) => setPublishError(err instanceof Error ? err.message : 'Publish failed'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commission policy"
        description="Create a draft with new slabs and publish to retire the current active policy."
      />

      <section className="portal-card space-y-3 p-4">
        <h2 className="text-sm font-semibold uppercase text-muted-foreground">Create a draft</h2>
        <p className="text-xs text-muted-foreground">
          Starts a copy of the default REFERRAL_COUNT slabs (1–2 → 10%, 3–5 → 15%, 6–10 → 20%,
          11+ → 25%). Edit via a future &ldquo;Edit slabs&rdquo; screen or directly via the API.
        </p>
        <Input
          aria-label="Notes"
          placeholder="Notes for this draft (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <Button
          type="button"
          disabled={createDraft.isPending}
          onClick={() =>
            createDraft.mutate({
              method: 'REFERRAL_COUNT',
              combineFormula: 'MULTIPLY',
              countWindow: 'LIFETIME',
              notes,
              referralSlabs: [
                { minCount: 1, maxCount: 2, percentBps: 1000 },
                { minCount: 3, maxCount: 5, percentBps: 1500 },
                { minCount: 6, maxCount: 10, percentBps: 2000 },
                { minCount: 11, maxCount: null, percentBps: 2500 },
              ],
            })
          }
        >
          {createDraft.isPending ? 'Creating…' : 'Create REFERRAL_COUNT draft'}
        </Button>
        {createDraft.isError && (
          <p className="text-sm text-destructive">
            {createDraft.error instanceof Error ? createDraft.error.message : 'Create failed'}
          </p>
        )}
      </section>

      {list.isLoading && <Skeleton className="h-64 w-full" />}
      {list.isError && (
        <ErrorState message="Unable to load policies." onRetry={() => void list.refetch()} />
      )}

      {list.data && (
        <section className="portal-card overflow-x-auto p-0">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Window</th>
                <th className="px-4 py-3">Effective from</th>
                <th className="px-4 py-3">Published</th>
                <th className="px-4 py-3">Slabs</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id} className="border-b last:border-0">
                  <td className="px-4 py-3 font-mono">v{p.version}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_TONE[p.status]}`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{p.method}</td>
                  <td className="px-4 py-3 font-mono text-xs">{p.countWindow}</td>
                  <td className="px-4 py-3 text-xs">
                    {p.effectiveFrom ? formatDateTime(p.effectiveFrom) : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {p.publishedAt ? formatDateTime(p.publishedAt) : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {p.referralSlabs.length} × count, {p.incomeSlabs.length} × income
                  </td>
                  <td className="px-4 py-3">
                    {p.status === 'DRAFT' && (
                      <Button
                        size="sm"
                        type="button"
                        disabled={publish.isPending}
                        onClick={() => publish.mutate(p.id)}
                      >
                        Publish
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {publishError && <p className="text-sm text-destructive">{publishError}</p>}
    </div>
  );
}
