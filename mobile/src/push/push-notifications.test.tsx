import { act, render, waitFor } from '@testing-library/react-native';
import * as Push from 'expo-notifications';
import { PushNotifications } from './push-notifications';

const mockPost = jest.fn();
const mockPush = jest.fn();
const mockSetPushToken = jest.fn();
const mockInvalidate = jest.fn();
let mockSegments = ['(app)'];
const mockAuth = { client: { post: mockPost, patch: mockPost }, setPushToken: mockSetPushToken };
const mockRouter = { push: mockPush };
const mockCache = { invalidateQueries: mockInvalidate };

jest.mock('expo', () => ({ isRunningInExpoGo: () => false }));
jest.mock('react-native/Libraries/Utilities/Platform', () => {
  const android = { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default };
  return { __esModule: true, default: android, ...android };
});
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useSegments: () => mockSegments }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => mockCache }));
jest.mock('@/api/client', () => ({ requireApi: (value: unknown) => value }));
jest.mock('@/auth/auth-context', () => ({ useAuth: () => mockAuth }));

const tap = (id: string, data: Record<string, unknown>) =>
  ({ notification: { request: { identifier: id, content: { data } } } }) as unknown as Push.NotificationResponse;

beforeEach(() => {
  jest.clearAllMocks();
  mockSegments = ['(app)'];
  mockPost.mockResolvedValue({});
});

it('registers the phone once permission is given', async () => {
  await render(<PushNotifications />);
  await waitFor(() => expect(mockSetPushToken).toHaveBeenCalledWith('fcm-token'));
  expect(mockPost).toHaveBeenCalledWith('/notifications/devices', { token: 'fcm-token', platform: 'android' });
});

it('does not register when permission is refused', async () => {
  jest.mocked(Push.getPermissionsAsync).mockResolvedValueOnce({ granted: false, canAskAgain: false } as never);
  await render(<PushNotifications />);
  await act(async () => undefined);
  expect(Push.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(mockPost).not.toHaveBeenCalled();
});

it('opens the tapped screen after a closed app starts, and only once', async () => {
  const response = tap('m1', { type: 'LOAN_APPROVED', referenceId: 'loan-1' });
  jest.mocked(Push.getLastNotificationResponse).mockReturnValueOnce(response);
  await render(<PushNotifications />);
  const listener = jest.mocked(Push.addNotificationResponseReceivedListener).mock.calls[0][0];
  await act(async () => listener(response));
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith('/(app)/loans/loan-1');
});

it('waits for the signed-in screens before opening anything', async () => {
  mockSegments = ['(auth)'];
  await render(<PushNotifications />);
  expect(Push.getLastNotificationResponse).not.toHaveBeenCalled();
});

it('refreshes the app when a notification arrives while it is open', async () => {
  await render(<PushNotifications />);
  const received = jest.mocked(Push.addNotificationReceivedListener).mock.calls[0][0];
  await act(async () => received({} as never));
  expect(mockInvalidate).toHaveBeenCalled();
  expect(Push.setNotificationHandler).toHaveBeenCalled();
});
