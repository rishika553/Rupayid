'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rupayaid/ui';
import { ApplicationTimeline } from '@/components/loans/application-timeline';
import { RepaymentSchedulePanel } from '@/components/loans/repayment-schedule-panel';
import { Badge, statusTone } from '@/components/ui/badge';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import {
  useAcceptRevisedTerms,
  useLoan,
  useLoanRepaymentPreview,
  useLoanRepaymentSchedule,
} from '@/hooks/use-customer-data';
import { applicationStatusLabel } from '@/lib/application-stages';
import { formatDate, formatInr, formatInstallments, statusLabel } from '@/lib/format';

const IN_REVIEW = ['DRAFT', 'ELIGIBILITY_CHECK', 'SUBMITTED', 'UNDER_REVIEW'];
const NOT_APPROVED = [...IN_REVIEW, 'REJECTED', 'CANCELLED', 'WITHDRAWN', 'EXPIRED'];

export default function LoanTrackingPage() {
  const params = useParams<{ id: string }>();
  const query = useLoan(params.id);
  const scheduleQuery = useLoanRepaymentSchedule(params.id);
  const previewQuery = useLoanRepaymentPreview(params.id);
  const acceptTerms = useAcceptRevisedTerms();
  const { toast } = useToast();
  const loan = query.data;
  const preview = previewQuery.data;
  const previewReady = preview && preview.ready;
  const needsAcceptance = Boolean(previewReady && preview.requiresAcceptance);

  const onAccept = async () => {
    try {
      await acceptTerms.mutateAsync(params.id);
      toast({ title: 'Revised terms accepted', description: 'Your loan is now approved and awaiting disbursement.' });
    } catch (err) {
      toast({
        title: 'Could not accept terms',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  if (query.isLoading) {
    return <Skeleton className="h-72" />;
  }
  if (query.error || !loan) {
    return <ErrorState message="These funds could not be loaded." onRetry={() => void query.refetch()} />;
  }

  // Until RupayAid approves and sets the interest, show only what the customer submitted.
  if (!previewReady && !previewQuery.isLoading && NOT_APPROVED.includes(loan.status)) {
    const inReview = IN_REVIEW.includes(loan.status);
    const rejection = [...(loan.timeline ?? [])].reverse().find((event) => event.toState === 'REJECTED' && event.reason);
    return (
      <div>
        <PageHeader
          title={loan.applicationNumber}
          description="Your funds request"
          action={<Badge tone={statusTone(loan.status)}>{applicationStatusLabel(loan.status)}</Badge>}
        />
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Request details</CardTitle>
            <CardDescription>
              {inReview
                ? 'Our team is reviewing your request. Once approved, you will see the approved amount, interest and total repayment here.'
                : rejection
                  ? `Reason: ${rejection.reason}`
                  : statusLabel(loan.status)}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-muted-foreground">Amount requested</p>
              <p className="text-base font-semibold">{formatInr(loan.requestedAmount)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Repayment requested</p>
              <p className="text-base font-semibold">{formatInstallments(loan.tenureMonths, loan.repaymentFrequency)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Submitted on</p>
              <p className="text-base font-semibold">{formatDate(loan.applicationDate)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Status</p>
              <p className="text-base font-semibold">{applicationStatusLabel(loan.status)}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="text-lg">Timeline</CardTitle>
          </CardHeader>
          <CardContent>
            <ApplicationTimeline application={{ status: loan.status, timeline: loan.timeline }} />
          </CardContent>
        </Card>
        <p className="mt-4 text-sm">
          <Link className="text-primary underline-offset-4 hover:underline" href="/loans">
            Back to My Funds
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={loan.applicationNumber}
        description={loan.loanProduct?.name || 'Your funds'}
        action={<Badge tone={statusTone(loan.status)}>{applicationStatusLabel(loan.status)}</Badge>}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Approved amount</CardDescription>
            <CardTitle className="text-xl">{formatInr(loan.approvedAmount)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Outstanding</CardDescription>
            <CardTitle className="text-xl">{formatInr(loan.outstandingAmount)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Next repayment</CardDescription>
            <CardTitle className="text-lg">
              {loan.nextRepayment ? formatInr(loan.nextRepayment.amount) : 'None due'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {loan.nextRepayment ? `${formatDate(loan.nextRepayment.dueDate)} · ${statusLabel(loan.nextRepayment.status)}` : 'No upcoming EMI'}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Money sent to your bank</CardDescription>
            <CardTitle className="text-xl">
              {loan.disbursementDate
                ? formatInr(loan.disbursementAmount || loan.approvedAmount)
                : loan.disbursementStatus
                  ? statusLabel(loan.disbursementStatus)
                  : 'Not sent yet'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {loan.disbursementDate ? `Sent on ${formatDate(loan.disbursementDate)}` : 'Your funds will show here once they are sent to your bank.'}
            {loan.disbursementReference ? ` · Ref ${loan.disbursementReference}` : ''}
            {loan.disbursementAccount ? ` · A/c ${loan.disbursementAccount}` : ''}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Timeline</CardTitle>
            <CardDescription>Where your application is now.</CardDescription>
          </CardHeader>
          <CardContent>
            <ApplicationTimeline application={{ status: loan.status, timeline: loan.timeline }} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Financial breakdown</CardTitle>
            <CardDescription>Set by RupayAid when your request was approved.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <p>Product {loan.loanProduct?.name || '—'}</p>
            <p>
              Interest {previewReady ? formatInr(preview.interestAmount) : 'Set at approval'}
            </p>
            <p>Requested {loan.requestedAmount ? formatInr(loan.requestedAmount) : '—'}</p>
            <p>Applied {formatDate(loan.applicationDate)}</p>
            <p>Approved {formatDate(loan.approvalDate)}</p>
            <p>Money sent on {formatDate(loan.disbursementDate)}</p>
            {previewReady ? <p>Total payable {formatInr(preview.totalPayable)}</p> : null}
          </CardContent>
        </Card>
      </div>

      {previewReady ? (
        <Card className={`mt-4 ${needsAcceptance ? 'border-amber-300' : ''}`}>
          <CardHeader>
            <CardTitle className="text-lg">
              {needsAcceptance ? 'Revised terms – please review' : 'Repayment terms'}
            </CardTitle>
            <CardDescription>
              {needsAcceptance
                ? 'RupayAid has set these terms. Accept them so your funds can be sent to your bank.'
                : 'Repayment terms approved by RupayAid.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-muted-foreground">Principal</p>
              <p className="text-base font-semibold">{formatInr(preview.principal)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Interest</p>
              <p className="text-base font-semibold">{formatInr(preview.interestAmount)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Total payable</p>
              <p className="text-base font-semibold">{formatInr(preview.totalPayable)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">
                {preview.frequency === 'ONE_TIME'
                  ? 'One payment (funds + interest)'
                  : `EMI × ${preview.installmentCount} (${preview.frequency.toLowerCase()})`}
              </p>
              <p className="text-base font-semibold">{formatInr(preview.installmentAmount)}</p>
            </div>
            {needsAcceptance ? (
              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-3 pt-2">
                <Button size="sm" onClick={onAccept} disabled={acceptTerms.isPending}>
                  {acceptTerms.isPending ? 'Accepting…' : 'Accept these terms'}
                </Button>
                <p className="text-xs text-muted-foreground">
                  By accepting, you agree to repay {formatInr(preview.totalPayable)}{' '}
                  {preview.frequency === 'ONE_TIME'
                    ? 'in a single payment.'
                    : `in ${preview.installmentCount} ${preview.frequency.toLowerCase()} installments.`}
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-4">
        {scheduleQuery.isLoading ? (
          <Skeleton className="h-48" />
        ) : scheduleQuery.data ? (
          <RepaymentSchedulePanel schedule={scheduleQuery.data} />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Repayment schedule</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">No EMI schedule yet.</p>
            </CardContent>
          </Card>
        )}
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-lg">Payment history</CardTitle>
        </CardHeader>
        <CardContent>
          {(loan.paymentHistory || []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {loan.paymentHistory?.map((row) => (
                <li key={row.id} className="flex flex-col gap-1 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    {row.method} · {statusLabel(row.type)}
                    {row.reference ? <span className="block font-mono text-xs text-muted-foreground">{row.reference}</span> : null}
                  </span>
                  <span className="flex items-center gap-2">
                    {formatInr(row.amount)}
                    <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <Button asChild variant="outline" size="sm">
              <Link href="/payments">Pay EMI</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/loans">My Funds</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
