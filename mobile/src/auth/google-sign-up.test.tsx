import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GoogleSignInProvider } from './google-sign-in-provider';
import { GoogleSignUpForm } from './google-sign-up-form';

const mockSignIn = jest.fn();
const mockPreview = jest.fn();
let mockResponse: unknown = null;
jest.mock('./auth-context', () => ({ useAuth: () => ({ signInWithGoogle: mockSignIn, previewGoogle: mockPreview }) }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock('expo-auth-session/providers/google', () => ({ useIdTokenAuthRequest: () => [{}, mockResponse, jest.fn()] }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('react-native-safe-area-context', () => ({
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  SafeAreaView: require('react-native').View,
}));

const person = { email: 'asha@example.com', firstName: 'Asha', lastName: 'Rao' };
beforeEach(() => {
  jest.clearAllMocks();
  mockSignIn.mockResolvedValue(undefined);
  mockResponse = { type: 'success', params: { id_token: 'google-token' } };
});

async function connect() {
  const onNewAccount = jest.fn();
  await render(<GoogleSignInProvider onError={jest.fn()} onBusyChange={jest.fn()} onNewAccount={onNewAccount} />);
  await act(async () => undefined);
  return onNewAccount;
}

it('signs an existing customer straight in', async () => {
  mockPreview.mockResolvedValue({ exists: true, ...person });
  const onNewAccount = await connect();
  expect(mockSignIn).toHaveBeenCalledWith('google-token');
  expect(onNewAccount).not.toHaveBeenCalled();
});

it('asks a new customer to confirm before any account is created', async () => {
  mockPreview.mockResolvedValue({ exists: false, ...person });
  const onNewAccount = await connect();
  expect(mockSignIn).not.toHaveBeenCalled();
  expect(onNewAccount).toHaveBeenCalledWith({ exists: false, ...person, idToken: 'google-token' });
});

it('prefills the Google name, keeps the last name optional and checks the referral code', async () => {
  const onError = jest.fn();
  await render(
    <GoogleSignUpForm account={{ exists: false, ...person, idToken: 'google-token' }} onError={onError} onCancel={jest.fn()} />,
  );
  expect(screen.getByLabelText('First name').props.value).toBe('Asha');
  await fireEvent.changeText(screen.getByLabelText('Last name (optional)'), '');
  await fireEvent.changeText(screen.getByLabelText('Referral code (optional)'), 'nope');
  await fireEvent.press(screen.getByText('Create account'));
  expect(onError).toHaveBeenCalledWith('Enter a valid referral code, or leave it blank.');
  expect(mockSignIn).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Referral code (optional)'), 'rap-abcd2345');
  await fireEvent.press(screen.getByText('Create account'));
  expect(mockSignIn).toHaveBeenCalledWith('google-token', { firstName: 'Asha', lastName: '', referralCode: 'RAP-ABCD2345' });
});
