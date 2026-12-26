import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createSign } from 'crypto';
import { boundedFetch } from '../../../common/http/bounded-fetch';

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

export type FcmMessage = { title: string; body: string; data: Record<string, string> };

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Accepts the service account JSON as is, or base64-encoded for hosts that dislike multi-line values. */
export function parseServiceAccount(raw?: string): ServiceAccount | null {
  const text = raw?.trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8')) as Partial<ServiceAccount>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) return null;
    return {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
    };
  } catch {
    return null;
  }
}

/** Minimal FCM HTTP v1 client; signs its own service-account token, so no Firebase SDK is needed. */
@Injectable()
export class FcmClient {
  private readonly logger = new Logger(FcmClient.name);
  private readonly account: ServiceAccount | null;
  private access?: { token: string; expiresAt: number };

  constructor(config: ConfigService) {
    const raw = config.get<string>('FIREBASE_SERVICE_ACCOUNT');
    this.account = parseServiceAccount(raw);
    if (raw?.trim() && !this.account) {
      this.logger.error('FIREBASE_SERVICE_ACCOUNT is not a valid service account; push notifications are off');
    }
  }

  get configured() {
    return this.account !== null;
  }

  /** Resolves to 'unregistered' when the app was removed or the token replaced. */
  async send(token: string, message: FcmMessage): Promise<'sent' | 'unregistered'> {
    if (!this.account) throw new ServiceUnavailableException('Firebase is not configured');
    const response = await boundedFetch(
      `https://fcm.googleapis.com/v1/projects/${this.account.project_id}/messages:send`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${await this.accessToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body },
            data: message.data,
            android: {
              priority: 'HIGH',
              // Same tag replaces the earlier banner, so a retry cannot show the update twice.
              notification: { channel_id: 'default', tag: message.data.notificationId },
            },
            apns: { payload: { aps: { sound: 'default' } } },
          },
        }),
      },
    );
    if (response.ok) return 'sent';
    const body = (await response.json().catch(() => ({}))) as {
      error?: { message?: string; status?: string; details?: Array<{ errorCode?: string }> };
    };
    const code = body.error?.details?.find((item) => item.errorCode)?.errorCode;
    if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH') return 'unregistered';
    if (response.status === 401) this.access = undefined;
    throw new ServiceUnavailableException(`Firebase rejected the message (${code || body.error?.status || response.status})`);
  }

  private async accessToken() {
    if (this.access && this.access.expiresAt > Date.now() + 60_000) return this.access.token;
    const account = this.account!;
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
      iss: account.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url');
    const response = await boundedFetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }).toString(),
    });
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
    if (!response.ok || !body.access_token) throw new ServiceUnavailableException('Firebase sign-in failed');
    this.access = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return this.access.token;
  }
}
