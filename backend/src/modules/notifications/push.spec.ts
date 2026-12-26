import { generateKeyPairSync } from 'crypto';
import { FcmClient, parseServiceAccount } from './providers/fcm.client';
import { NotificationsService } from './notifications.service';
import { PushDevicesService } from './push-devices.service';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const account = JSON.stringify({ project_id: 'demo', client_email: 'push@demo.test', private_key: privateKey });
const realFetch = global.fetch;
const key = process.env.KYC_ENCRYPTION_KEY;

beforeAll(() => { process.env.KYC_ENCRYPTION_KEY = 'unit-test-key-'.repeat(4); });
afterAll(() => {
  global.fetch = realFetch;
  if (key === undefined) delete process.env.KYC_ENCRYPTION_KEY;
  else process.env.KYC_ENCRYPTION_KEY = key;
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe('FcmClient', () => {
  const message = { title: 'T', body: 'B', data: { notificationId: 'n1', type: 'KYC_APPROVED' } };
  const client = (raw?: string) => new FcmClient({ get: () => raw } as never);

  it('reads raw or base64 credentials and stays off when they are missing or broken', () => {
    expect(parseServiceAccount(account)?.project_id).toBe('demo');
    expect(parseServiceAccount(Buffer.from(account).toString('base64'))?.project_id).toBe('demo');
    expect(parseServiceAccount('{oops')).toBeNull();
    expect(client().configured).toBe(false);
  });

  it('signs in once, sends, and reports removed apps', async () => {
    const calls: string[] = [];
    let reply = json(200, { name: 'ok' });
    global.fetch = jest.fn(async (url: string) => {
      calls.push(String(url));
      return String(url).includes('oauth2') ? json(200, { access_token: 'at', expires_in: 3600 }) : reply;
    }) as never;
    const fcm = client(account);
    await expect(fcm.send('t', message)).resolves.toBe('sent');
    reply = json(404, { error: { details: [{ errorCode: 'UNREGISTERED' }] } });
    await expect(fcm.send('t', message)).resolves.toBe('unregistered');
    reply = json(500, { error: { status: 'INTERNAL' } });
    await expect(fcm.send('t', message)).rejects.toThrow(/INTERNAL/);
    expect(calls.filter((url) => url.includes('oauth2'))).toHaveLength(1);
  });
});

describe('PushDevicesService', () => {
  it('stores tokens encrypted, prunes dead ones and does not resend to a phone already reached', async () => {
    const rows: Array<Record<string, string>> = [];
    let data: Record<string, unknown> = {};
    const prisma = {
      deviceToken: {
        upsert: jest.fn(async ({ create }: { create: Record<string, string> }) => rows.push({ id: `d${rows.length + 1}`, ...create })),
        findMany: jest.fn(async ({ skip }: { skip?: number }) => (skip ? [] : rows)),
        deleteMany: jest.fn(),
      },
      notification: { update: jest.fn(async (input: { data: { data: Record<string, unknown> } }) => { data = input.data.data; }) },
    };
    const outcomes: Record<string, string> = { good: 'sent', gone: 'unregistered', flaky: 'error' };
    const fcm = { configured: true, send: jest.fn(async (token: string) => { if (outcomes[token] === 'error') throw new Error('busy'); return outcomes[token]; }) };
    const service = new PushDevicesService(prisma as never, fcm as never);
    for (const token of ['good', 'gone', 'flaky']) await service.register('u1', token, 'android');
    expect(rows[0].tokenEncrypted).not.toContain('good');
    const input = { id: 'n1', userId: 'u1', title: 'T', body: 'B', eventType: 'KYC_APPROVED', referenceId: 'k1' };
    await expect(service.deliver({ ...input, data })).rejects.toThrow('busy');
    expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({ where: { id: 'd2' } });
    outcomes.flaky = 'sent';
    rows.splice(1, 1);
    await service.deliver({ ...input, data });
    expect(fcm.send.mock.calls.filter(([token]) => token === 'good')).toHaveLength(1);
  });
});

describe('push routing and staff alerts', () => {
  const build = (reach: boolean) => {
    const rows: Array<Record<string, unknown>> = [];
    const prisma = {
      user: { findUnique: jest.fn(async () => ({ email: 'a@b.c', phoneNumber: '+919876543210' })) },
      notificationTemplate: { findUnique: jest.fn(async () => null) },
      notification: {
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => { rows.push(data); return { id: 'n', ...data }; }),
        findMany: jest.fn(async () => [{ id: 's1', eventType: 'STAFF_FUNDS_REQUEST', referenceId: 'loan-1', status: 'SENT', title: 'Old', body: 'RA-2026-000012 for ₹5,000 is waiting for review.', createdAt: new Date(), data: { link: '/admin/loans/loan-1' } }]),
        count: jest.fn(async () => 1),
      },
      loanApplication: { findMany: jest.fn(async () => [{ id: 'loan-1', applicationNumber: 'RA-2026-000012', amountRequested: '5000.00', user: { firstName: 'Asha', lastName: '' } }]) },
    };
    const service = new NotificationsService(prisma as never, { enqueue: jest.fn(async () => undefined) } as never, { get: () => 'secret' } as never, { canReach: async () => reach } as never);
    return { rows, service };
  };

  it('adds push beside in-app for customer events, but never for codes', async () => {
    const { rows, service } = build(true);
    await service.publish({ eventType: 'REFERRAL_REGISTERED', userId: 'u1', dedupeKey: 'k', variables: { name: 'Ravi' } });
    expect(rows.map((row) => [row.type, row.dedupeKey])).toEqual([['INAPP', 'k:INAPP'], ['PUSH', 'k:PUSH']]);
    rows.length = 0;
    await service.publish({ eventType: 'OTP', userId: 'u1', variables: { otp: '123456' } });
    expect(rows.map((row) => row.type)).toEqual(['SMS']);
  });

  it('shows the customer name on funds alerts, including ones saved with the old wording', async () => {
    const list = await build(false).service.findForStaff('admin');
    expect(list.data[0]).toMatchObject({
      body: 'Asha has submitted a funds application for ₹5,000 – Waiting for Review.',
      applicationNumber: 'RA-2026-000012',
      link: '/admin/loans/loan-1',
    });
  });
});
