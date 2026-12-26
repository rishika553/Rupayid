'use client';

import { useState } from 'react';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from '@rupayaid/ui';
import { Badge, statusTone } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toaster';
import { useAuth } from '@/components/providers/auth-provider';
import {
  useCreateRepaymentPayment,
  useVerifyRepaymentPayment,
} from '@/hooks/use-customer-data';
import { openRazorpayCheckout } from '@/lib/razorpay-checkout';
import { formatDate, formatInr, statusLabel } from '@/lib/format';
import type { CustomerRepaymentSchedule } from '@/lib/types';

export function RepaymentSchedulePanel({ schedule }: { schedule: CustomerRepaymentSchedule }) {
  const next = schedule.nextPayment;
  const { toast } = useToast();
  const { user } = useAuth();
  const create = useCreateRepaymentPayment();
  const verify = useVerifyRepaymentPayment();
  const [payingNumber, setPayingNumber] = useState<number | null>(null);

  async function startPayment(installmentNumber: number) {
    if (payingNumber !== null) return;
    setPayingNumber(installmentNumber);
    try {
      const payment = await create.mutateAsync({
        loanId: schedule.loanId,
        installmentNumber,
        idempotencyKey: crypto.randomUUID(),
      });
      if (!payment.checkout) {
        toast({
          title: 'Payment started',
          description: 'Waiting for bank confirmation.',
        });
        return;
      }
      const result = await openRazorpayCheckout({
        keyId: payment.checkout.keyId,
        orderId: payment.checkout.orderId,
        amountMinor: payment.checkout.amountMinor,
        currency: payment.checkout.currency,
        description: `Installment ${installmentNumber}`,
        name: user ? `${user.firstName} ${user.lastName}` : undefined,
        email: user?.email,
        contact: user?.phoneNumber,
      });
      if (result.status === 'success') {
        try {
          await verify.mutateAsync({
            paymentId: payment.id,
            razorpayOrderId: result.response.razorpay_order_id,
            razorpayPaymentId: result.response.razorpay_payment_id,
            razorpaySignature: result.response.razorpay_signature,
          });
          toast({ title: 'Payment received', description: 'Your repayment has been confirmed.' });
        } catch {
          toast({
            title: 'Confirming your payment',
            description: 'We received your payment and are waiting for the bank to confirm it.',
          });
        }
      } else if (result.status === 'failed') {
        toast({ title: 'Payment failed', description: result.reason, variant: 'destructive' });
      } else {
        toast({
          title: 'Payment not completed',
          description: 'You closed the payment window. You can try again.',
        });
      }
    } catch (error) {
      toast({
        title: 'Could not start payment',
        description: error instanceof Error ? error.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setPayingNumber(null);
    }
  }

  if (schedule.installments.length === 0) {
    return (
      <EmptyState title="No EMIs yet" description="Your EMI schedule will appear here once your funds are sent to your bank." />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Next payment</CardDescription>
            <CardTitle className="text-xl">{next ? `Installment ${next.installmentNumber}` : 'None due'}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {next ? statusLabel(next.status) : 'All installments are settled'}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Due date</CardDescription>
            <CardTitle className="text-xl">{next ? formatDate(next.dueDate) : '—'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Amount due</CardDescription>
            <CardTitle className="text-xl">{next ? formatInr(next.outstanding) : formatInr('0.00')}</CardTitle>
          </CardHeader>
          {next ? (
            <CardContent>
              <Button
                size="sm"
                disabled={payingNumber !== null}
                onClick={() => void startPayment(next.installmentNumber)}
              >
                {payingNumber === next.installmentNumber
                  ? 'Opening checkout…'
                  : next.status === 'UPCOMING'
                    ? 'Pay this EMI early'
                    : 'Pay now'}
              </Button>
            </CardContent>
          ) : null}
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Paid amount</CardDescription>
            <CardTitle className="text-xl">{formatInr(schedule.totals.amountPaid)}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Of {formatInr(schedule.totals.totalDue)} billed
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Outstanding amount</CardDescription>
            <CardTitle className="text-xl">{formatInr(schedule.totals.outstanding)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Complete schedule</CardTitle>
          <CardDescription>Pay each EMI yourself — nothing is debited automatically. The balance updates after each confirmed payment.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {schedule.installments.map((row) => {
              const overdue = row.status === 'OVERDUE';
              const isLoadingThis = payingNumber === row.installmentNumber;
              return (
                <li
                  key={`${row.installmentNumber}-${row.dueDate}`}
                  className={cn(
                    'rounded-lg border p-4 text-sm',
                    overdue && 'border-red-300 bg-red-50',
                  )}
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className={cn('font-medium', overdue && 'text-red-900')}>
                        Installment {row.installmentNumber} · {formatDate(row.dueDate)}
                      </p>
                      <p className={cn('mt-1 text-muted-foreground', overdue && 'text-red-800/80')}>
                        Principal {formatInr(row.principal)} · Interest {formatInr(row.interest)}
                        {row.fees !== '0.00' ? ` · Fees ${formatInr(row.fees)}` : ''}
                      </p>
                    </div>
                    <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge>
                  </div>
                  <dl className="mt-3 grid gap-2 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-muted-foreground">Total due</dt>
                      <dd>{formatInr(row.totalDue)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Paid</dt>
                      <dd>{formatInr(row.amountPaid)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Outstanding</dt>
                      <dd className={cn(overdue && 'font-semibold text-red-900')}>{formatInr(row.outstanding)}</dd>
                    </div>
                  </dl>
                  {row.status !== 'PAID' && row.outstanding !== '0.00' ? (
                    <div className="mt-3">
                      <Button
                        size="sm"
                        variant={row.status === 'UPCOMING' ? 'outline' : 'default'}
                        disabled={payingNumber !== null}
                        onClick={() => void startPayment(row.installmentNumber)}
                      >
                        {isLoadingThis
                          ? 'Opening checkout…'
                          : row.status === 'UPCOMING'
                            ? 'Pay this EMI early'
                            : 'Pay this installment'}
                      </Button>
                      {row.status === 'UPCOMING' ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Due on {formatDate(row.dueDate)}. You can clear it any time before then.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
