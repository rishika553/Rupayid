'use client';

import Link from 'next/link';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rupayaid/ui';
import { Badge, statusTone } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toaster';
import { useDeleteLoanApplication } from '@/hooks/use-customer-data';
import { formatInr, formatInstallments, statusLabel } from '@/lib/format';
import type { LoanApplication } from '@/lib/types';

const DELETABLE = new Set(['DRAFT', 'ELIGIBILITY_CHECK', 'CANCELLED', 'REJECTED']);

export function ApplicationList({ applications }: { applications: LoanApplication[] }) {
  const { toast } = useToast();
  const remove = useDeleteLoanApplication();

  if (applications.length === 0) {
    return (
      <EmptyState
        title="No requests yet"
        description="Your funds applications and their progress will appear here."
        actionHref="/loans/apply"
        actionLabel="Request for Funds"
      />
    );
  }

  async function onDelete(id: string, applicationNumber: string) {
    if (typeof window !== 'undefined' && !window.confirm(`Delete application ${applicationNumber}? This cannot be undone.`)) {
      return;
    }
    try {
      await remove.mutateAsync(id);
      toast({ title: 'Application deleted', description: applicationNumber });
    } catch (error) {
      toast({
        title: 'Could not delete application',
        description: error instanceof Error ? error.message : 'Try again',
        variant: 'destructive',
      });
    }
  }

  return (
    <ul className="space-y-3">
      {applications.map((loan) => (
        <li key={loan.id}>
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="text-lg">{loan.applicationNumber}</CardTitle>
                <CardDescription>
                  {loan.loanProduct?.name || 'Loan'} · {formatInr(loan.amountRequested)} · {formatInstallments(loan.tenureMonths, loan.repaymentFrequency)}
                </CardDescription>
              </div>
              <Badge tone={statusTone(loan.status)}>{statusLabel(loan.status)}</Badge>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={`/loans/${loan.id}`}>Track application</Link>
              </Button>
              {DELETABLE.has(loan.status) ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  disabled={remove.isPending}
                  onClick={() => void onDelete(loan.id, loan.applicationNumber)}
                >
                  Delete
                </Button>
              ) : null}
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  );
}
