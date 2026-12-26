'use client';

import Link from 'next/link';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rupayaid/ui';
import { Badge, statusTone } from '@/components/ui/badge';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { FundsLimitCard } from '@/components/loans/funds-limit-card';
import { useFundsLimit, useMyTrackedLoans } from '@/hooks/use-customer-data';
import { applicationStatusLabel } from '@/lib/application-stages';
import { formatDate, formatInr, formatInstallments } from '@/lib/format';

export default function LoansPage() {
  const loansQuery = useMyTrackedLoans();
  const limitQuery = useFundsLimit();
  const limit = limitQuery.data;
  const loans = Array.isArray(loansQuery.data) ? loansQuery.data : [];
  const canRequest = limit?.canRequestFunds ?? false;

  if (loansQuery.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  }
  if (loansQuery.error) {
    return <ErrorState message="Unable to load your funds." onRetry={() => void loansQuery.refetch()} />;
  }

  return (
    <div>
      <PageHeader
        title="My Funds"
        description="Track status, outstanding balance, and the next repayment."
        action={
          canRequest ? (
            <Button asChild>
              <Link href="/loans/apply">Request for Funds</Link>
            </Button>
          ) : (
            <Button disabled title={limit?.reason || undefined}>Request for Funds</Button>
          )
        }
      />

      {limit ? <FundsLimitCard limit={limit} /> : null}

      {loans.length === 0 ? (
        <EmptyState
          title="No funds applications yet"
          description="Your applications, their progress and funds sent to your bank will appear here."
          actionHref={canRequest ? '/loans/apply' : undefined}
          actionLabel="Request for Funds"
        />
      ) : (
        <ul className="space-y-3">
          {loans.map((loan) => (
            <li key={loan.id}>
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <CardTitle className="text-lg">{loan.applicationNumber}</CardTitle>
                    <CardDescription>
                      {formatInr(loan.approvedAmount || loan.requestedAmount || loan.outstandingAmount)} · {formatInstallments(loan.tenureMonths, loan.repaymentFrequency)}
                    </CardDescription>
                  </div>
                  <Badge tone={statusTone(loan.status)}>{applicationStatusLabel(loan.status)}</Badge>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p>Outstanding {formatInr(loan.outstandingAmount)}</p>
                  <p>
                    Next repayment{' '}
                    {loan.nextRepayment
                      ? `${formatInr(loan.nextRepayment.amount)} on ${formatDate(loan.nextRepayment.dueDate)}`
                      : 'None due'}
                  </p>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/loans/${loan.id}`}>View funds</Link>
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
