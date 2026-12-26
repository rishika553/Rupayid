export type StageState = 'done' | 'current' | 'failed' | 'upcoming';

const STAGES = ['Application Submitted', 'Under Review', 'Approved / Rejected', 'Disbursement Processing', 'Funds Disbursed'];

const POSITION: Record<string, number> = {
  ELIGIBILITY_CHECK: 0,
  SUBMITTED: 0,
  UNDER_REVIEW: 1,
  APPROVED: 2,
  REJECTED: 2,
  CANCELLED: 2,
  WITHDRAWN: 2,
  EXPIRED: 2,
  DISBURSEMENT_PENDING: 3,
  DISBURSED: 5,
  ACTIVE: 5,
  CLOSED: 5,
};
const STOPPED = ['REJECTED', 'CANCELLED', 'WITHDRAWN', 'EXPIRED'];

function words(status: string) {
  return status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' ');
}

/** The five customer-facing stages, worked out only from the status the server returned. */
export function applicationStages(status: string): Array<{ label: string; state: StageState }> {
  const position = POSITION[status] ?? -1;
  const stopped = STOPPED.includes(status);
  return STAGES.map((label, index) => ({
    label: index === 2 && position >= 2 ? (stopped ? words(status) : 'Approved') : label,
    state: index < position ? 'done' : index > position ? 'upcoming' : stopped ? 'failed' : 'current',
  }));
}

export function applicationStatusLabel(status: string): string {
  if (status === 'SUBMITTED' || status === 'ELIGIBILITY_CHECK') return 'Waiting for Review';
  if (status === 'UNDER_REVIEW') return 'Under Review';
  if (status === 'DISBURSEMENT_PENDING') return 'Disbursement Processing';
  if (status === 'DISBURSED' || status === 'ACTIVE') return 'Funds Disbursed';
  return words(status);
}
