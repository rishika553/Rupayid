import { BadRequestException } from '@nestjs/common';
import { decryptField, encryptField } from '../../common/crypto/field-encryption';

export type SensitiveInput = {
  panNumber?: string;
  panLastFour?: string;
  aadhaarNumber?: string;
  aadhaarLastFour?: string;
  accountNumber?: string;
  /** Older app versions send the full account number in this field. */
  accountLastFour?: string;
  accountHolderName?: string;
  ifsc?: string;
};

export type StoredSensitive = {
  panLastFour?: string | null;
  panEncrypted?: string | null;
  aadhaarLastFour?: string | null;
  aadhaarEncrypted?: string | null;
  accountLastFour?: string | null;
  accountNumberEncrypted?: string | null;
  accountHolderName?: string | null;
  ifsc?: string | null;
};

const clean = (value?: string) => value?.replace(/\s+/g, '').toUpperCase() || undefined;

export function lastFour(value?: string | null): string | null {
  return value ? value.slice(-4) : null;
}

/** Turns submitted ID and bank numbers into the columns to store. Untouched fields are left out. */
export function sensitiveUpdate(input: SensitiveInput, current?: StoredSensitive | null) {
  const pan = clean(input.panNumber);
  const aadhaar = clean(input.aadhaarNumber);
  const panLast = pan ? pan.slice(-4) : clean(input.panLastFour);
  const aadhaarLast = aadhaar ? aadhaar.slice(-4) : clean(input.aadhaarLastFour);
  const legacyAccount = clean(input.accountLastFour);
  const account = clean(input.accountNumber) ?? (legacyAccount && legacyAccount.length > 4 ? legacyAccount : undefined);
  if (!account && legacyAccount && legacyAccount !== lastFour(current?.accountLastFour)) {
    throw new BadRequestException('Enter the full account number (9–18 digits)');
  }

  const accountChanged = account !== undefined && account !== readAccountNumber(current);
  const holder = input.accountHolderName?.replace(/\s+/g, ' ').trim();
  const ifsc = clean(input.ifsc);
  const bankChanged =
    accountChanged ||
    Boolean(holder && holder !== current?.accountHolderName) ||
    Boolean(ifsc && ifsc !== current?.ifsc);

  return {
    ...(panLast ? { panLastFour: panLast } : {}),
    ...(pan
      ? { panEncrypted: encryptField(pan, 'pan') }
      : panLast && panLast !== current?.panLastFour
        ? { panEncrypted: null }
        : {}),
    ...(aadhaarLast ? { aadhaarLastFour: aadhaarLast } : {}),
    ...(aadhaar
      ? { aadhaarEncrypted: encryptField(aadhaar, 'aadhaar') }
      : aadhaarLast && aadhaarLast !== current?.aadhaarLastFour
        ? { aadhaarEncrypted: null }
        : {}),
    ...(account
      ? { accountLastFour: account.slice(-4), accountNumberEncrypted: encryptField(account, 'bank-account') }
      : {}),
    ...(bankChanged
      ? { bankVerifiedAt: null, bankVerifiedById: null, bankVerificationMethod: null, bankVerificationReference: null }
      : {}),
  };
}

/** Full account number, or null when only the last four digits were ever stored. */
export function readAccountNumber(details?: StoredSensitive | null): string | null {
  if (details?.accountNumberEncrypted) return decryptField(details.accountNumberEncrypted, 'bank-account');
  // Rows saved before encryption hold the full number in accountLastFour.
  return details?.accountLastFour && details.accountLastFour.length > 4 ? details.accountLastFour : null;
}

/** Copy of a KYC details row that is safe to keep in history snapshots. */
export function withoutSensitive<T extends object>(details: T | null) {
  if (!details) return null;
  const rest: T & StoredSensitive = { ...details };
  delete rest.panEncrypted;
  delete rest.aadhaarEncrypted;
  delete rest.accountNumberEncrypted;
  rest.accountLastFour = lastFour(rest.accountLastFour);
  return rest;
}
