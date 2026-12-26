import { applicationStages, applicationStatusLabel } from './application-stages';
import { notificationRoute } from './notification-route';

const states = (status: string) => applicationStages(status).map((stage) => stage.state);

it('follows the status from the server', () => {
  expect(states('SUBMITTED')).toEqual(['current', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  expect(states('REJECTED')).toEqual(['done', 'done', 'failed', 'upcoming', 'upcoming']);
  expect(states('DISBURSEMENT_PENDING')).toEqual(['done', 'done', 'done', 'current', 'upcoming']);
  expect(states('ACTIVE')).toEqual(['done', 'done', 'done', 'done', 'done']);
  expect(applicationStages('REJECTED')[2].label).toBe('Rejected');
  expect(applicationStatusLabel('SUBMITTED')).toBe('Waiting for Review');
});

it('opens the screen that matches each notification', () => {
  expect(notificationRoute('KYC_APPROVED')).toBe('/(app)/kyc');
  expect(notificationRoute('LOAN_APPROVED', 'l1')).toBe('/(app)/loans/l1');
  expect(notificationRoute('REPAYMENT_DUE', 'p1')).toBe('/(app)/repayments');
  expect(notificationRoute('REFERRAL_SUCCESSFUL')).toBe('/(app)/referral');
  expect(notificationRoute('SOMETHING_NEW')).toBeNull();
});
