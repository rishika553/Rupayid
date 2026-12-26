'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from '@rupayaid/ui';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/toaster';
import { adminApiClient, requireAdminApi } from '@/lib/admin-api-client';
import type { AdminLoanDetail, BankVerificationMethod } from '@/lib/admin-api-client';
import { formatDateTime, formatInr } from '@/lib/format';

const METHODS: Array<{ value: BankVerificationMethod; label: string }> = [
  { value: 'PENNY_DROP', label: 'Penny drop (₹1 transfer)' },
  { value: 'CANCELLED_CHEQUE', label: 'Cancelled cheque' },
  { value: 'PASSBOOK', label: 'Passbook' },
  { value: 'BANK_STATEMENT', label: 'Bank statement' },
];
const REVEAL_MS = 60_000;

/** Payout account from the approved KYC: masked until revealed, and confirmed before any payout starts. */
export function PayoutCard({ loan, canStart }: { loan: AdminLoanDetail; canStart: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [accountNumber, setAccountNumber] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [checked, setChecked] = useState(false);
  const [method, setMethod] = useState<BankVerificationMethod>('PENNY_DROP');
  const [reference, setReference] = useState('');
  const { beneficiary, blockedReason, canRevealAccount } = loan.payout;
  const amount = loan.approval?.approvedAmount ?? null;

  useEffect(() => {
    if (!accountNumber) return;
    const timer = window.setTimeout(() => setAccountNumber(null), REVEAL_MS);
    return () => window.clearTimeout(timer);
  }, [accountNumber]);

  const failed = (title: string) => (error: unknown) =>
    toast({ title, description: error instanceof Error ? error.message : undefined, variant: 'destructive' });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin'] });

  const reveal = useMutation({
    mutationFn: () => requireAdminApi(adminApiClient.beneficiaryReveal(loan.id)),
    onSuccess: (result) => setAccountNumber(result.accountNumber),
    onError: failed('Unable to show the account number'),
  });
  const verify = useMutation({
    mutationFn: () => requireAdminApi(adminApiClient.beneficiaryVerify(loan.id, { method, reference: reference.trim() })),
    onSuccess: async () => {
      toast({ title: 'Bank account marked as verified' });
      setReference('');
      await refresh();
    },
    onError: failed('Unable to verify the account'),
  });
  const start = useMutation({
    mutationFn: () =>
      requireAdminApi(adminApiClient.disbursementInitiate({ loanApplicationId: loan.id, amount: Number(amount), method: 'NEFT' })),
    onSuccess: async () => {
      setConfirming(false);
      toast({ title: 'NEFT payout started' });
      await refresh();
    },
    onError: async (error) => {
      failed('Unable to start the payout')(error);
      await refresh();
    },
  });

  if (!beneficiary) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>NEFT payout</CardTitle>
          <CardDescription>{blockedReason || 'No bank account is on record for this customer.'}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const details = (
    <dl className="grid gap-4 text-sm sm:grid-cols-2">
      <Detail label="Account holder name" value={beneficiary.accountHolderName} />
      <div>
        <dt className="text-xs text-muted-foreground">Account number</dt>
        <dd className="mt-1 flex flex-wrap items-center gap-2 font-mono font-medium">
          {accountNumber ?? (beneficiary.accountLastFour ? `•••• •••• ${beneficiary.accountLastFour}` : '—')}
          {canRevealAccount ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={reveal.isPending}
              onClick={() => (accountNumber ? setAccountNumber(null) : reveal.mutate())}
            >
              {accountNumber ? 'Hide' : reveal.isPending ? 'Loading…' : 'Reveal'}
            </Button>
          ) : null}
        </dd>
      </div>
      <Detail label="Bank name" value={beneficiary.bankName} />
      <Detail label="IFSC code" value={beneficiary.ifsc} />
      <Detail label="Payout amount" value={amount ? formatInr(amount) : null} />
    </dl>
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>NEFT payout</CardTitle>
          <Badge tone={beneficiary.verification ? 'success' : 'warning'}>
            {beneficiary.verification ? 'Bank account verified' : 'Bank account not verified'}
          </Badge>
        </div>
        <CardDescription>
          Taken from the customer’s approved KYC.
          {canRevealAccount ? ' Revealing the account number is recorded in the audit log.' : ' Only finance admins can reveal the account number.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {details}

        {beneficiary.verification ? (
          <p className="text-xs text-muted-foreground">
            Verified {formatDateTime(beneficiary.verification.verifiedAt)} ·{' '}
            {METHODS.find((item) => item.value === beneficiary.verification?.method)?.label ?? 'Method not recorded'}
            {beneficiary.verification.reference ? ` · Ref ${beneficiary.verification.reference}` : ''}
          </p>
        ) : canRevealAccount ? (
          <form
            className="space-y-3 rounded-xl border p-4"
            onSubmit={(event) => {
              event.preventDefault();
              verify.mutate();
            }}
          >
            <p className="text-sm text-muted-foreground">
              Check with the bank or a document that this account belongs to the customer, then record how you checked it.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="verifyMethod">How it was checked</Label>
                <select
                  id="verifyMethod"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={method}
                  onChange={(event) => setMethod(event.target.value as BankVerificationMethod)}
                >
                  {METHODS.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="verifyReference">Reference</Label>
                <Input
                  id="verifyReference"
                  value={reference}
                  maxLength={100}
                  placeholder="UTR or document reference"
                  onChange={(event) => setReference(event.target.value)}
                />
              </div>
            </div>
            <Button type="submit" size="sm" variant="outline" disabled={verify.isPending || reference.trim().length < 3}>
              {verify.isPending ? 'Saving…' : 'Mark as verified'}
            </Button>
          </form>
        ) : null}

        {canStart ? (
          <div className="space-y-2">
            {blockedReason ? <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">{blockedReason}</p> : null}
            <Button
              type="button"
              disabled={Boolean(blockedReason) || !amount}
              onClick={() => {
                setChecked(false);
                setConfirming(true);
              }}
            >
              Review NEFT payout
            </Button>
          </div>
        ) : null}
      </CardContent>

      <Dialog.Root open={confirming} onOpenChange={(open) => !start.isPending && setConfirming(open)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content className="portal-root fixed left-1/2 top-1/2 z-50 max-h-[90vh] min-h-0 w-[min(100%-2rem,34rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border bg-card p-6 shadow-lg">
            <Dialog.Title className="text-lg font-semibold">Confirm NEFT payout</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-muted-foreground">
              {loan.applicationNumber} · {loan.customer.name}. Check every detail. Only one payout can be started for an application.
            </Dialog.Description>
            <div className="my-5">{details}</div>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
              <span>I have checked the account and the amount.</span>
            </label>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" disabled={start.isPending} onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={!checked || start.isPending} onClick={() => start.mutate()}>
                {start.isPending ? 'Starting…' : `Start payout of ${formatInr(amount)}`}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium">{value || '—'}</dd>
    </div>
  );
}
