'use client';

import { PageHeader } from '@/components/ui/feedback';
import { LoanApplyForm } from '@/components/loans/loan-apply-form';

export default function ApplyIndexPage() {
  return (
    <div>
      <PageHeader
        title="Request for Funds"
        description="Enter the funds details and submit your request."
      />
      <LoanApplyForm />
    </div>
  );
}
