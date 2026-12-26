import { decryptField, encryptField } from './field-encryption';
import { readAccountNumber, sensitiveUpdate, withoutSensitive } from '../../modules/kyc/kyc-sensitive';

const previous = process.env.KYC_ENCRYPTION_KEY;
beforeEach(() => {
  process.env.KYC_ENCRYPTION_KEY = 'unit-test-key-'.repeat(4);
});
afterAll(() => {
  if (previous === undefined) delete process.env.KYC_ENCRYPTION_KEY;
  else process.env.KYC_ENCRYPTION_KEY = previous;
});

describe('field encryption', () => {
  it('round-trips, never repeats a ciphertext and never contains the number', () => {
    const first = encryptField('ABCDE1234F', 'pan');
    expect(decryptField(first, 'pan')).toBe('ABCDE1234F');
    expect(encryptField('ABCDE1234F', 'pan')).not.toBe(first);
    expect(first).not.toContain('1234');
  });
  it('fails for another purpose, a changed key or tampered data', () => {
    const sealed = encryptField('ABCDE1234F', 'pan');
    expect(() => decryptField(sealed, 'aadhaar')).toThrow();
    process.env.KYC_ENCRYPTION_KEY = 'another-key-for-tests-'.repeat(3);
    expect(() => decryptField(sealed, 'pan')).toThrow();
  });
  it('refuses to store anything without a key', () => {
    delete process.env.KYC_ENCRYPTION_KEY;
    expect(() => encryptField('x', 'pan')).toThrow(/not configured/);
  });
});

describe('KYC number storage', () => {
  it('stores only last four in the open and accepts the older full-number field', () => {
    const saved = sensitiveUpdate({ panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123', accountLastFour: '123456789012' });
    expect(saved).toMatchObject({ panLastFour: '234F', aadhaarLastFour: '0123', accountLastFour: '9012', bankVerifiedAt: null });
    expect(JSON.stringify(saved)).not.toMatch(/ABCDE1234F|234567890123|123456789012/);
    expect(readAccountNumber(saved)).toBe('123456789012');
  });
  it('keeps the bank check when nothing about the account changed, and clears it when it did', () => {
    const current = { ...sensitiveUpdate({ accountNumber: '123456789012' }), accountHolderName: 'Asha', ifsc: 'SBIN0000001' };
    expect(sensitiveUpdate({ accountNumber: '123456789012', accountHolderName: 'Asha', ifsc: 'SBIN0000001' }, current)).not.toHaveProperty('bankVerifiedAt');
    expect(sensitiveUpdate({ accountLastFour: '9012' }, current)).toEqual({});
    expect(sensitiveUpdate({ ifsc: 'HDFC0000001' }, current)).toHaveProperty('bankVerifiedAt', null);
    expect(() => sensitiveUpdate({ accountLastFour: '1111' }, current)).toThrow(/full account number/);
  });
  it('drops a stored PAN when an older app sends a different last four', () => {
    const current = sensitiveUpdate({ panNumber: 'ABCDE1234F' });
    expect(sensitiveUpdate({ panLastFour: '234F' }, current)).toEqual({ panLastFour: '234F' });
    expect(sensitiveUpdate({ panLastFour: '999K' }, current)).toEqual({ panLastFour: '999K', panEncrypted: null });
  });
  it('reads older plaintext rows and keeps them out of snapshots', () => {
    expect(readAccountNumber({ accountLastFour: '123456789012' })).toBe('123456789012');
    expect(readAccountNumber({ accountLastFour: '9012' })).toBeNull();
    expect(withoutSensitive({ city: 'Pune', accountLastFour: '123456789012', panEncrypted: 'v1.x' })).toEqual({ city: 'Pune', accountLastFour: '9012' });
  });
});
