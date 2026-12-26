import { INDIA_STATE_NAMES, isValidStateCity } from '@/lib/india-locations';
import { z } from 'zod';
import type { KycApplication } from '@/lib/types';
import { isoDate } from '@/lib/kyc';

function adultDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return false;
  }
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - 18);
  return date <= cutoff;
}

export function toTenDigitMobile(value?: string | null) {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

export const kycPersonalSchema = z.object({
  phoneNumber: z.string().superRefine((value, ctx) => {
    const digits = value.replace(/\D/g, '');
    if (!digits) {
      ctx.addIssue({ code: 'custom', message: 'Mobile number is required' });
      return;
    }
    if (digits.length !== 10) {
      ctx.addIssue({ code: 'custom', message: 'Enter exactly 10 digits' });
      return;
    }
    if (!/^[6-9]\d{9}$/.test(digits)) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit mobile number' });
    }
  }),
  dateOfBirth: z
    .string()
    .min(1, 'Enter your date of birth')
    .refine(adultDate, 'You must be at least 18 years old'),
  gender: z.string().min(1, 'Select your gender'),
  fatherOrSpouseName: z.string().min(2, 'Enter father or spouse name'),
  maritalStatus: z.string().min(1, 'Select marital status'),
});

export const kycAddressSchema = z.object({
  addressLine1: z.string().min(3, 'Enter your address'),
  city: z.string().min(1, 'Select your city'),
  state: z.string().min(1, 'Select your state or Union Territory'),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  residenceType: z.string().min(1, 'Select residence type'),
}).superRefine((value, ctx) => {
  if (value.state && !INDIA_STATE_NAMES.includes(value.state)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['state'], message: 'Choose a state or Union Territory from the list' });
  } else if (value.city && !isValidStateCity(value.state, value.city)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['city'], message: 'Choose a city from the list for the selected state' });
  }
});

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/i;

/** Numbers already on file stay blank in the form, so blank is fine when one is stored. */
export const kycIdentitySchema = z
  .object({
    panNumber: z.string().trim().refine((value) => !value || PAN.test(value), 'Enter a valid 10-character PAN (e.g. ABCDE1234F)'),
    aadhaarNumber: z.string().trim().refine((value) => !value || /^[2-9]\d{11}$/.test(value), 'Enter a valid 12-digit Aadhaar number'),
    panOnFile: z.boolean(),
    aadhaarOnFile: z.boolean(),
    idDocumentType: z.string().min(1, 'Select the ID you will upload'),
  })
  .refine((value) => Boolean(value.panNumber || value.aadhaarNumber || value.panOnFile || value.aadhaarOnFile), {
    message: 'Enter your PAN or Aadhaar number',
    path: ['aadhaarNumber'],
  });

export const kycBankSchema = z
  .object({
    includeBank: z.boolean(),
    accountHolderName: z.string(),
    accountNumber: z.string(),
    accountOnFile: z.boolean(),
    ifsc: z.string(),
    bankName: z.string(),
    accountType: z.string(),
  })
  .superRefine((value, ctx) => {
    // Bank details are mandatory for KYC: funds are sent only to a verified bank account.
    if (value.accountHolderName.trim().length < 2) {
      ctx.addIssue({ code: 'custom', path: ['accountHolderName'], message: 'Enter the account holder name' });
    }
    if (!(value.accountOnFile && !value.accountNumber.trim()) && !/^\d{9,18}$/.test(value.accountNumber.trim())) {
      ctx.addIssue({ code: 'custom', path: ['accountNumber'], message: 'Enter a valid account number (9–18 digits)' });
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(value.ifsc)) {
      ctx.addIssue({ code: 'custom', path: ['ifsc'], message: 'Enter a valid IFSC' });
    }
    if (value.bankName.trim().length < 2) {
      ctx.addIssue({ code: 'custom', path: ['bankName'], message: 'Enter the bank name' });
    }
    if (!value.accountType) {
      ctx.addIssue({ code: 'custom', path: ['accountType'], message: 'Select account type' });
    }
  });

export const kycFormSchema = z.object({
  phoneNumber: z.string(),
  dateOfBirth: z.string(),
  gender: z.string(),
  fatherOrSpouseName: z.string(),
  maritalStatus: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string(),
  city: z.string(),
  state: z.string(),
  pincode: z.string(),
  residenceType: z.string(),
  panNumber: z.string(),
  aadhaarNumber: z.string(),
  panOnFile: z.boolean(),
  aadhaarOnFile: z.boolean(),
  idDocumentType: z.string(),
  includeBank: z.boolean(),
  accountHolderName: z.string(),
  accountNumber: z.string(),
  accountOnFile: z.boolean(),
  ifsc: z.string(),
  bankName: z.string(),
  accountType: z.string(),
});

export type KycFormValues = z.infer<typeof kycFormSchema>;

export const KYC_FORM_DEFAULTS: KycFormValues = {
  phoneNumber: '',
  dateOfBirth: '',
  gender: '',
  fatherOrSpouseName: '',
  maritalStatus: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
  residenceType: '',
  panNumber: '',
  aadhaarNumber: '',
  panOnFile: false,
  aadhaarOnFile: false,
  idDocumentType: '',
  includeBank: true,
  accountHolderName: '',
  accountNumber: '',
  accountOnFile: false,
  ifsc: '',
  bankName: '',
  accountType: '',
};

export const STEP_SCHEMAS = {
  1: kycPersonalSchema,
  2: kycAddressSchema,
  3: kycIdentitySchema,
  4: kycBankSchema,
} as const;

export function valuesFromKyc(application: KycApplication): KycFormValues {
  const bank = application.bank;
  return {
    ...KYC_FORM_DEFAULTS,
    phoneNumber: toTenDigitMobile(application.contact?.phoneNumber),
    dateOfBirth: isoDate(application.personal?.dateOfBirth),
    gender: application.personal?.gender || '',
    fatherOrSpouseName: application.personal?.fatherOrSpouseName || '',
    maritalStatus: application.personal?.maritalStatus || '',
    addressLine1: application.address?.addressLine1 || '',
    addressLine2: application.address?.addressLine2 || '',
    city: application.address?.city || '',
    state: application.address?.state || '',
    pincode: application.address?.pincode || '',
    residenceType: application.address?.residenceType || '',
    panOnFile: Boolean(application.identity?.panOnFile),
    aadhaarOnFile: Boolean(application.identity?.aadhaarOnFile),
    idDocumentType: application.identity?.idDocumentType || '',
    includeBank: true,
    accountHolderName: bank?.accountHolderName || '',
    accountOnFile: Boolean(bank?.accountLastFour),
    ifsc: bank?.ifsc || '',
    bankName: bank?.bankName || '',
    accountType: bank?.accountType || '',
  };
}

export function kycPatchBody(values: KycFormValues): Record<string, string> {
  const body: Record<string, string> = {};
  const fields: Array<Exclude<keyof KycFormValues, 'includeBank' | 'panOnFile' | 'aadhaarOnFile' | 'accountOnFile'>> = [
    'phoneNumber',
    'dateOfBirth',
    'gender',
    'fatherOrSpouseName',
    'maritalStatus',
    'addressLine1',
    'city',
    'state',
    'pincode',
    'residenceType',
    'aadhaarNumber',
    'idDocumentType',
  ];
  for (const field of fields) {
    const value = values[field];
    if (value.trim()) {
      body[field] = field === 'phoneNumber' ? toTenDigitMobile(value) : value.trim();
    }
  }
  if (values.panNumber.trim()) body.panNumber = values.panNumber.trim().toUpperCase();
  if (values.accountHolderName.trim()) body.accountHolderName = values.accountHolderName.trim();
  if (values.accountNumber.trim()) body.accountNumber = values.accountNumber.trim();
  if (values.ifsc.trim()) body.ifsc = values.ifsc.trim().toUpperCase();
  if (values.bankName.trim()) body.bankName = values.bankName.trim();
  if (values.accountType.trim()) body.accountType = values.accountType.trim();
  return body;
}
