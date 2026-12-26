import { describe, expect, it } from 'vitest';
import { applicationStages, applicationStatusLabel } from './application-stages';

const states = (status: string) => applicationStages(status).map((stage) => stage.state);

describe('applicationStages', () => {
  it('follows the server status', () => {
    expect(states('SUBMITTED')).toEqual(['current', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
    expect(states('UNDER_REVIEW')).toEqual(['done', 'current', 'upcoming', 'upcoming', 'upcoming']);
    expect(states('DISBURSEMENT_PENDING')).toEqual(['done', 'done', 'done', 'current', 'upcoming']);
    expect(states('ACTIVE')).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(states('DRAFT')).toEqual(Array(5).fill('upcoming'));
  });
  it('names the decision', () => {
    expect(applicationStages('UNDER_REVIEW')[2].label).toBe('Approved / Rejected');
    expect(applicationStages('APPROVED')[2]).toEqual({ label: 'Approved', state: 'current' });
    expect(applicationStages('REJECTED')[2]).toEqual({ label: 'Rejected', state: 'failed' });
    expect(applicationStatusLabel('SUBMITTED')).toBe('Waiting for Review');
  });
});
