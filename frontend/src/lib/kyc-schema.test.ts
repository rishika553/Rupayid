import { describe, expect, it } from 'vitest';
import {
  toTenDigitMobile,
  kycPersonalSchema,
  kycAddressSchema,
  kycIdentitySchema,
  kycPatchBody,
  KYC_FORM_DEFAULTS,
} from './kyc-schema';

describe('toTenDigitMobile', () => {
  it('strips a +91 country code', () => {
    expect(toTenDigitMobile('+91 98765 43210')).toBe('9876543210');
  });
  it('strips a leading zero on an 11-digit number', () => {
    expect(toTenDigitMobile('09876543210')).toBe('9876543210');
  });
  it('keeps the last 10 digits when longer', () => {
    expect(toTenDigitMobile('009198765432109')).toBe('8765432109');
  });
  it('returns empty for empty input', () => {
    expect(toTenDigitMobile(null)).toBe('');
  });
});

describe('kycPersonalSchema', () => {
  const base = {
    phoneNumber: '9876543210',
    dateOfBirth: '1995-01-01',
    gender: 'male',
    fatherOrSpouseName: 'Ramesh',
    maritalStatus: 'single',
  };

  it('accepts a valid personal payload', () => {
    expect(kycPersonalSchema.safeParse(base).success).toBe(true);
  });

  it('rejects a phone that does not start with 6-9', () => {
    const result = kycPersonalSchema.safeParse({ ...base, phoneNumber: '5876543210' });
    expect(result.success).toBe(false);
  });

  it('rejects a DOB under 18', () => {
    const recent = new Date();
    recent.setFullYear(recent.getFullYear() - 10);
    const iso = recent.toISOString().slice(0, 10);
    const result = kycPersonalSchema.safeParse({ ...base, dateOfBirth: iso });
    expect(result.success).toBe(false);
  });
});

describe('kycAddressSchema', () => {
  it('accepts a listed city for its state and rejects a mismatched pair', () => {
    const base = { addressLine1: '123 Main', pincode: '400001', residenceType: 'rented' };
    expect(kycAddressSchema.safeParse({ ...base, state: 'Maharashtra', city: 'Mumbai' }).success).toBe(true);
    expect(kycAddressSchema.safeParse({ ...base, state: 'Kerala', city: 'Mumbai' }).success).toBe(false);
    expect(kycAddressSchema.safeParse({ ...base, state: 'MH', city: 'Mumbai' }).success).toBe(false);
  });
  it('requires a 6-digit pincode', () => {
    const result = kycAddressSchema.safeParse({
      addressLine1: '123 Main',
      city: 'Mumbai',
      state: 'MH',
      pincode: '40000',
      residenceType: 'rented',
    });
    expect(result.success).toBe(false);
  });
});

describe('kycIdentitySchema', () => {
  const base = { panNumber: '', aadhaarNumber: '', panOnFile: false, aadhaarOnFile: false, idDocumentType: 'PAN_CARD' };
  const valid = (values: Partial<typeof base>) => kycIdentitySchema.safeParse({ ...base, ...values }).success;

  it('requires a full PAN or Aadhaar unless one is already on file', () => {
    expect(valid({})).toBe(false);
    expect(valid({ panNumber: 'ABCDE1234F' })).toBe(true);
    expect(valid({ aadhaarNumber: '234567890123' })).toBe(true);
    expect(valid({ panOnFile: true })).toBe(true);
    expect(valid({ panNumber: '234F' })).toBe(false);
  });
});

describe('kycPatchBody', () => {
  it('sends the full numbers only when typed', () => {
    expect(kycPatchBody(KYC_FORM_DEFAULTS)).toEqual({});
    expect(kycPatchBody({ ...KYC_FORM_DEFAULTS, panNumber: 'abcde1234f', accountNumber: '234567890123', panOnFile: true })).toEqual({
      panNumber: 'ABCDE1234F',
      accountNumber: '234567890123',
    });
  });
});
