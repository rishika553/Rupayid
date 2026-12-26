'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import { Button, Card, CardContent } from '@rupayaid/ui';
import { Badge, statusTone } from '@/components/ui/badge';
import { ErrorState } from '@/components/ui/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { useLoan } from '@/hooks/use-customer-data';
import { applicationStatusLabel } from '@/lib/application-stages';
import { formatDate, formatInr } from '@/lib/format';

export default function ApplicationSubmittedPage() {
  const { id } = useParams<{ id: string }>();
  const query = useLoan(id);
  const loan = query.data;

  if (query.isLoading) return <Skeleton className="mx-auto h-96 max-w-lg" />;
  if (query.error || !loan) {
    return <ErrorState message="This application could not be loaded." onRetry={() => void query.refetch()} />;
  }

  const submitted = loan.status !== 'DRAFT';
  const rows = [
    ['Application ID', loan.applicationNumber],
    ['Requested amount', formatInr(loan.requestedAmount)],
    ['Submitted on', submitted ? formatDate(loan.applicationDate) : 'Not submitted'],
  ];
  return (
    <Card className="mx-auto max-w-lg">
      <CardContent className="p-6 text-center sm:p-8">
        {submitted ? <CheckCircle2 className="mx-auto size-14 text-emerald-600" aria-hidden /> : null}
        <h1 className="mt-4 font-display text-2xl font-extrabold tracking-[-0.03em] text-primary">
          {submitted ? 'Application Submitted Successfully' : 'Application not submitted'}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {submitted
            ? 'Your funds application has been submitted successfully.'
            : 'This application is still a draft. Finish and submit it to start the review.'}
        </p>
        <dl className="mt-6 divide-y rounded-xl border text-left text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge tone={statusTone(loan.status)}>{applicationStatusLabel(loan.status)}</Badge>
            </dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Button asChild>
            <Link href={submitted ? `/loans/${loan.id}` : '/loans/apply'}>
              {submitted ? 'Track application' : 'Finish application'}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Back to home</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
