import { ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

export type EncryptedFieldPurpose = 'pan' | 'aadhaar' | 'bank-account' | 'device-token';

const PREFIX = 'v1.';

function key(): Buffer {
  const secret = process.env.KYC_ENCRYPTION_KEY?.trim();
  // No fallback on purpose: a guessable default would make the stored numbers readable.
  if (!secret || secret.length < 32) {
    throw new ServiceUnavailableException('Secure storage is not configured. Please try again later.');
  }
  return createHash('sha256').update(secret).digest();
}

export function hasEncryptionKey(): boolean {
  return (process.env.KYC_ENCRYPTION_KEY?.trim().length ?? 0) >= 32;
}

/** The purpose is authenticated, so a value copied into another column fails to decrypt. */
export function encryptField(value: string, purpose: EncryptedFieldPurpose): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function decryptField(payload: string, purpose: EncryptedFieldPurpose): string {
  if (!payload.startsWith(PREFIX)) throw new Error('Unknown encrypted field format');
  const packed = Buffer.from(payload.slice(PREFIX.length), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key(), packed.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
}
