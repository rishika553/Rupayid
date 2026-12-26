import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { decryptField, encryptField } from '../../common/crypto/field-encryption';
import { PrismaService } from '../prisma/prisma.service';
import { FcmClient } from './providers/fcm.client';

const MAX_DEVICES_PER_USER = 10;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class PushDevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fcm: FcmClient,
  ) {}

  /** The token identifies the phone, so signing in as someone else on it moves it to that account. */
  async register(userId: string, token: string, platform: string) {
    const tokenHash = hash(token);
    await this.prisma.deviceToken.upsert({
      where: { tokenHash },
      create: { userId, tokenHash, tokenEncrypted: encryptField(token, 'device-token'), platform },
      update: { userId, platform, lastSeenAt: new Date() },
    });
    const stale = await this.prisma.deviceToken.findMany({
      where: { userId },
      orderBy: { lastSeenAt: 'desc' },
      skip: MAX_DEVICES_PER_USER,
      select: { id: true },
    });
    if (stale.length) await this.prisma.deviceToken.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
    return { registered: true };
  }

  async unregister(userId: string, token: string) {
    await this.prisma.deviceToken.deleteMany({ where: { userId, tokenHash: hash(token) } });
    return { registered: false };
  }

  async canReach(userId: string) {
    return this.fcm.configured && (await this.prisma.deviceToken.count({ where: { userId } })) > 0;
  }

  /** Sends to each phone once. Phones already reached are remembered, so a retry skips them. */
  async deliver(input: {
    id: string;
    userId: string;
    title: string;
    body: string;
    eventType: string;
    referenceId: string | null;
    data: Record<string, unknown>;
  }) {
    const devices = await this.prisma.deviceToken.findMany({ where: { userId: input.userId } });
    const reached = new Set(Array.isArray(input.data.reachedDevices) ? (input.data.reachedDevices as string[]) : []);
    let failure: unknown;
    for (const device of devices) {
      if (reached.has(device.id)) continue;
      try {
        const outcome = await this.fcm.send(decryptField(device.tokenEncrypted, 'device-token'), {
          title: input.title,
          body: input.body,
          data: {
            notificationId: input.id,
            type: input.eventType,
            ...(input.referenceId ? { referenceId: input.referenceId } : {}),
          },
        });
        if (outcome === 'unregistered') {
          await this.prisma.deviceToken.deleteMany({ where: { id: device.id } });
          continue;
        }
        reached.add(device.id);
        await this.prisma.notification.update({
          where: { id: input.id },
          data: { data: { ...input.data, reachedDevices: [...reached] } as never },
        });
      } catch (error) {
        failure = error;
      }
    }
    if (failure) throw failure;
    return `fcm-${reached.size}-of-${devices.length}`;
  }
}
