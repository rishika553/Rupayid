'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, CardContent, CardHeader, CardTitle, Input } from '@rupayaid/ui';
import { PayoutCard } from '@/components/admin/payout-card';
import { Badge, statusTone } from '@/components/ui/badge';
import { ErrorState, PageHeader } from '@/components/ui/feedback';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toaster';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import { formatDate, formatDateTime, formatInr, formatInstallments, statusLabel } from '@/lib/format';

type ApprovalFrequency = 'MONTHLY' | 'WEEKLY' | 'ONE_TIME';

const LIMIT_BASIS = {
  REFERRAL_CODE: 'Joined with a referral code',
  EXISTING_ACCOUNT: 'Account from before the referral code rule',
  NO_REFERRAL_CODE: 'Joined without a referral code',
} as const;
const REVIEWABLE = ['SUBMITTED', 'ELIGIBILITY_CHECK', 'UNDER_REVIEW'];
const DISBURSABLE = ['APPROVED', 'DISBURSEMENT_PENDING'];

export default function AdminLoanDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [amount, setAmount] = useState('');
  const [tenure, setTenure] = useState('');
  const [interestPct, setInterestPct] = useState('');
  const [frequency, setFrequency] = useState<ApprovalFrequency>('MONTHLY');
  const [rejectReason, setRejectReason] = useState('');

  const query = useQuery({
    queryKey: ['admin', 'loans', id],
    enabled: Boolean(id),
    queryFn: () => requireAdminApi(adminApiClient.loanById(id)),
  });

  const loan = query.data;

  useEffect(() => {
    if (!loan) {
      return;
    }
    setAmount(loan.amountRequested);
    setTenure(String(loan.tenureMonths));
    const requested = loan.repaymentFrequency;
    setFrequency(requested === 'WEEKLY' || requested === 'ONE_TIME' ? requested : 'MONTHLY');
  }, [loan]);

  const parsedPrincipal = Number(amount);
  const parsedInterestPct = Number(interestPct);
  const interestPctValid = interestPct.trim() !== '' && Number.isFinite(parsedInterestPct) && parsedInterestPct >= 0 && parsedInterestPct <= 100;
  // Flat interest on the approved amount for the whole repayment, e.g. 9% of ₹10,000 = ₹900.
  const parsedInterestAmount = interestPctValid ? Math.round(parsedPrincipal * parsedInterestPct) / 100 : NaN;
  const parsedInstallmentCount = Number(tenure);
  const tenureOutOfRange =
    tenure.trim() !== '' &&
    (!Number.isInteger(parsedInstallmentCount) || parsedInstallmentCount < 1 || parsedInstallmentCount > 365);
  const canPreview =
    Number.isFinite(parsedPrincipal) &&
    parsedPrincipal > 0 &&
    Number.isFinite(parsedInterestAmount) &&
    parsedInterestAmount >= 0 &&
    Number.isInteger(parsedInstallmentCount) &&
    parsedInstallmentCount > 0 &&
    !tenureOutOfRange;
  const totalPayable = canPreview ? parsedPrincipal + parsedInterestAmount : 0;
  const perInstallment = canPreview ? (frequency === 'ONE_TIME' ? totalPayable : totalPayable / parsedInstallmentCount) : 0;

  const approve = useMutation({
    mutationFn: () =>
      requireAdminApi(
        adminApiClient.loanApprove(id, {
          approvedAmount: Number(amount),
          approvedTenure: Number(tenure),
          approvedInterest: Number((parsedInterestPct / 100).toFixed(4)),
          interestAmount: parsedInterestAmount,
          repaymentFrequency: frequency,
        }),
      ),
    onSuccess: async () => {
      toast({ title: 'Funds approved', description: 'The customer can now see the total and EMI schedule.' });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'loans'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (error) =>
      toast({
        title: 'Unable to approve',
        description: error instanceof Error ? error.message : undefined,
        variant: 'destructive',
      }),
  });

  const reject = useMutation({
    mutationFn: () => requireAdminApi(adminApiClient.loanReject(id, rejectReason)),
    onSuccess: async () => {
      toast({ title: 'Funds request rejected' });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'loans'] });
    },
    onError: (error) =>
      toast({
        title: 'Unable to reject',
        description: error instanceof Error ? error.message : undefined,
        variant: 'destructive',
      }),
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (query.isError || !loan) {
    return <ErrorState message="Unable to load this funds request." onRetry={() => void query.refetch()} />;
  }

  const canReview = REVIEWABLE.includes(loan.currentState);
  const canDisburse = DISBURSABLE.includes(loan.currentState);

  return (
    <div className="space-y-6">
      <PageHeader
        title={loan.applicationNumber}
        description={`${loan.customer.name} · ${loan.product?.name || 'Funds'}`}
        action={
          <Button asChild variant="outline">
            <Link href="/admin/loans">Back to funds</Link>
          </Button>
        }
      />

      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Requested</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{formatInr(loan.amountRequested)}</p>
            <p className="text-sm text-muted-foreground">
              {formatInstallments(loan.tenureMonths, loan.repaymentFrequency)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge tone={statusTone(loan.status)}>{statusLabel(loan.status)}</Badge>
            <p className="mt-2 text-sm text-muted-foreground">Submitted {formatDateTime(loan.submittedAt)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Customer</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-medium">{loan.customer.name}</p>
            <p className="text-sm text-muted-foreground">{loan.customer.email || '—'}</p>
            <p className="text-sm text-muted-foreground">{loan.customer.mobile || 'Mobile not added'}</p>
            <p className="mt-2 text-sm">
              Eligible funds limit <span className="font-semibold">{formatInr(loan.fundsLimit.maxAmount)}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {LIMIT_BASIS[loan.fundsLimit.basis]} · {loan.fundsLimit.referralCount} successful referral
              {loan.fundsLimit.referralCount === 1 ? '' : 's'}
            </p>
          </CardContent>
        </Card>
      </section>

      {canReview ? (
        <Card>
          <CardHeader>
            <CardTitle>Decision</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="approvedAmount">Approved amount (principal)</Label>
                <Input id="approvedAmount" value={amount} onChange={(event) => setAmount(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="frequency">Repayment frequency</Label>
                <select
                  id="frequency"
                  value={frequency}
                  onChange={(event) => setFrequency(event.target.value as ApprovalFrequency)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="ONE_TIME">Days</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  {frequency === 'ONE_TIME'
                    ? 'Funds + interest paid in one go after the number of days.'
                    : `Funds + interest split into equal ${frequency === 'WEEKLY' ? 'weekly' : 'monthly'} EMIs.`}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="approvedTenure">
                  {frequency === 'ONE_TIME' ? 'Number of days' : frequency === 'WEEKLY' ? 'Number of weeks (EMIs)' : 'Number of months (EMIs)'}
                </Label>
                <Input
                  id="approvedTenure"
                  inputMode="numeric"
                  value={tenure}
                  onChange={(event) => setTenure(event.target.value)}
                  placeholder={frequency === 'ONE_TIME' ? 'e.g. 15' : 'e.g. 3'}
                  aria-invalid={tenureOutOfRange}
                />
                {tenureOutOfRange ? (
                  <p className="text-xs text-destructive">Enter a whole number from 1 to 365.</p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="interestPct">Interest (%)</Label>
                <Input
                  id="interestPct"
                  inputMode="decimal"
                  value={interestPct}
                  onChange={(event) => setInterestPct(event.target.value)}
                  placeholder="e.g. 9"
                  aria-invalid={interestPct.trim() !== '' && !interestPctValid}
                />
                <p className={`text-xs ${interestPct.trim() !== '' && !interestPctValid ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {interestPct.trim() !== '' && !interestPctValid
                    ? 'Enter a percentage between 0 and 100.'
                    : 'Flat interest on the approved amount for the whole repayment.'}
                </p>
              </div>
            </div>

            {canPreview ? (
              <div className="rounded-md border bg-muted/30 p-3 text-sm">
                <p className="font-medium">Customer will see:</p>
                <p className="mt-1 text-muted-foreground">
                  Principal {formatInr(parsedPrincipal)} + Interest {parsedInterestPct}% ({formatInr(parsedInterestAmount)}) ={' '}
                  <span className="font-semibold text-foreground">{formatInr(totalPayable)}</span>
                  {frequency === 'ONE_TIME'
                    ? `, paid in one go after ${parsedInstallmentCount} days.`
                    : `, split into ${parsedInstallmentCount} ${frequency === 'WEEKLY' ? 'weekly' : 'monthly'} EMIs of ~${formatInr(perInstallment.toFixed(2))} each.`}
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Fill the approved amount, {frequency === 'ONE_TIME' ? 'number of days' : 'number of EMIs'} and interest % to see what the customer will see.
              </p>
            )}

            <Button
              type="button"
              disabled={approve.isPending || !canPreview}
              onClick={() => approve.mutate()}
            >
              {approve.isPending ? 'Approving…' : 'Approve'}
            </Button>
            <div className="space-y-2">
              <Label htmlFor="rejectReason">Reject reason</Label>
              <Input
                id="rejectReason"
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                placeholder="Required to reject"
              />
              <Button
                type="button"
                variant="outline"
                disabled={reject.isPending || rejectReason.trim().length < 3}
                onClick={() => reject.mutate()}
              >
                {reject.isPending ? 'Rejecting…' : 'Reject'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {canDisburse || loan.disbursements.length > 0 ? <PayoutCard loan={loan} canStart={canDisburse} /> : null}

      {loan.disbursements.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Disbursements</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {loan.disbursements.map((row) => (
              <p key={row.id}>
                {formatInr(row.amount)} · {row.method} · {statusLabel(row.status)}
                {row.providerReference ? ` · ${row.providerReference}` : ''}
                {row.beneficiaryAccount ? ` · ${row.beneficiaryName || 'Account'} ending ${row.beneficiaryAccount}` : ''}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {loan.schedule.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Repayment schedule</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-2 text-left font-medium">#</th>
                  <th className="py-2 text-left font-medium">Due</th>
                  <th className="py-2 text-left font-medium">Amount</th>
                  <th className="py-2 text-left font-medium">Paid</th>
                  <th className="py-2 text-left font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {loan.schedule.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="py-2">{row.sequence}</td>
                    <td className="py-2">{formatDate(row.dueDate)}</td>
                    <td className="py-2">{formatInr(row.totalAmount)}</td>
                    <td className="py-2">{formatInr(row.paidAmount)}</td>
                    <td className="py-2">{statusLabel(row.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      {loan.timeline.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Timeline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {loan.timeline.map((event, index) => (
              <p key={`${event.createdAt}-${index}`}>
                {statusLabel(event.fromState)} → {statusLabel(event.toState)} · {formatDateTime(event.createdAt)}
                {event.reason ? ` · ${event.reason}` : ''}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
