import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationQueueService } from './notification-queue.service';
import { PushDevicesService } from './push-devices.service';
import { sealVariables } from './notification-payload.crypto';

export type CustomerNotificationEvent =
  | 'OTP'
  | 'PASSWORD_RESET'
  | 'KYC_SUBMITTED'
  | 'KYC_APPROVED'
  | 'KYC_REJECTED'
  | 'LOAN_SUBMITTED'
  | 'LOAN_APPROVED'
  | 'LOAN_REVISION_PENDING'
  | 'LOAN_REJECTED'
  | 'DISBURSEMENT'
  | 'REPAYMENT_DUE'
  | 'REPAYMENT_SUCCESSFUL'
  | 'PAYMENT_FAILED'
  | 'REFERRAL_REGISTERED'
  | 'REFERRAL_SUCCESSFUL'
  | 'REFERRAL_REWARD_CREDITED'
  | 'COMMISSION_PAID'
  | 'REPAYMENT_OVERDUE';

/** Staff-audience events. Stored as INAPP rows with this prefix and never shown in customer lists. */
export type StaffNotificationEvent =
  | 'NEW_CUSTOMER'
  | 'KYC_SUBMITTED'
  | 'KYC_REVIEWED'
  | 'REFERRAL_NEW'
  | 'REFERRAL_ELIGIBLE'
  | 'FUNDS_REQUEST'
  | 'EMI_PAID'
  | 'PAYMENT_FAILED';

export const STAFF_EVENT_PREFIX = 'STAFF_';

export type NotificationCategory = 'kyc' | 'funds' | 'repayments' | 'referrals' | 'account';
export type NotificationPreferences = Record<NotificationCategory, { email: boolean; sms: boolean }>;
export const NOTIFICATION_CATEGORIES: NotificationCategory[] = ['kyc', 'funds', 'repayments', 'referrals', 'account'];

const CATEGORY: Record<CustomerNotificationEvent, NotificationCategory | null> = {
  OTP: null,
  PASSWORD_RESET: null,
  KYC_SUBMITTED: 'kyc',
  KYC_APPROVED: 'kyc',
  KYC_REJECTED: 'kyc',
  LOAN_SUBMITTED: 'funds',
  LOAN_APPROVED: 'funds',
  LOAN_REVISION_PENDING: 'funds',
  LOAN_REJECTED: 'funds',
  DISBURSEMENT: 'funds',
  REPAYMENT_DUE: 'repayments',
  REPAYMENT_SUCCESSFUL: 'repayments',
  PAYMENT_FAILED: 'repayments',
  REPAYMENT_OVERDUE: 'repayments',
  REFERRAL_REGISTERED: 'referrals',
  REFERRAL_SUCCESSFUL: 'referrals',
  REFERRAL_REWARD_CREDITED: 'referrals',
  COMMISSION_PAID: 'referrals',
};

export function parseNotificationPreferences(value: unknown): NotificationPreferences {
  const raw = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const out = {} as NotificationPreferences;
  for (const category of NOTIFICATION_CATEGORIES) {
    const row = (raw[category] && typeof raw[category] === 'object' ? raw[category] : {}) as Record<string, unknown>;
    out[category] = { email: row.email !== false, sms: row.sms !== false };
  }
  return out;
}

type PublishInput = {
  eventType: CustomerNotificationEvent;
  userId: string;
  variables?: Record<string, unknown>;
  referenceId?: string;
  dedupeKey?: string;
  destination?: string;
};

/** Customer events also go to the phone; codes and reset links never do. */
const PUSH_EXCLUDED: CustomerNotificationEvent[] = ['OTP', 'PASSWORD_RESET'];

const ROUTES: Record<CustomerNotificationEvent, Array<'INAPP' | 'SMS' | 'EMAIL'>> = {
  OTP: ['SMS'],
  PASSWORD_RESET: ['EMAIL'],
  KYC_SUBMITTED: ['INAPP', 'EMAIL'],
  KYC_APPROVED: ['INAPP', 'EMAIL', 'SMS'],
  KYC_REJECTED: ['INAPP', 'EMAIL', 'SMS'],
  LOAN_SUBMITTED: ['INAPP', 'EMAIL'],
  LOAN_APPROVED: ['INAPP', 'EMAIL', 'SMS'],
  LOAN_REVISION_PENDING: ['INAPP', 'EMAIL', 'SMS'],
  LOAN_REJECTED: ['INAPP', 'EMAIL'],
  DISBURSEMENT: ['INAPP', 'EMAIL', 'SMS'],
  REPAYMENT_DUE: ['INAPP', 'EMAIL', 'SMS'],
  REPAYMENT_SUCCESSFUL: ['INAPP', 'EMAIL', 'SMS'],
  PAYMENT_FAILED: ['INAPP', 'SMS'],
  // No SMS: Digimiles needs a DLT-approved template per event.
  REFERRAL_REGISTERED: ['INAPP'],
  REFERRAL_SUCCESSFUL: ['INAPP', 'EMAIL'],
  REFERRAL_REWARD_CREDITED: ['INAPP', 'EMAIL'],
  COMMISSION_PAID: ['INAPP', 'EMAIL'],
  REPAYMENT_OVERDUE: ['INAPP', 'EMAIL'],
};

const COPY: Record<CustomerNotificationEvent, { title: string; body: string }> = {
  OTP: { title: 'Your RupayAid OTP', body: 'Your OTP is {{otp}}. It expires shortly.' },
  PASSWORD_RESET: {
    title: 'Reset your RupayAid password',
    body: 'Use this link to choose a new password. It expires in one hour: {{resetUrl}}',
  },
  KYC_SUBMITTED: { title: 'KYC submitted', body: 'Your KYC application {{reference}} is under review.' },
  KYC_APPROVED: { title: 'KYC approved', body: 'Your KYC verification has been approved.' },
  KYC_REJECTED: { title: 'KYC needs attention', body: 'Your KYC was rejected. {{reason}}' },
  LOAN_SUBMITTED: { title: 'Loan application submitted', body: 'Application {{applicationNumber}} was submitted.' },
  LOAN_APPROVED: { title: 'Loan approved', body: 'Application {{applicationNumber}} has been approved.' },
  LOAN_REVISION_PENDING: {
    title: 'Revised loan terms available',
    body: 'Application {{applicationNumber}} has revised terms (total payable ₹{{totalPayable}}). Open the app to accept or decline.',
  },
  LOAN_REJECTED: { title: 'Loan application update', body: 'Application {{applicationNumber}} was rejected. {{reason}}' },
  DISBURSEMENT: { title: 'Loan disbursed', body: '₹{{amount}} has been disbursed for {{applicationNumber}}.' },
  REPAYMENT_DUE: { title: 'Repayment due', body: 'Installment {{installmentNumber}} of ₹{{amount}} is due on {{dueDate}}.' },
  REPAYMENT_SUCCESSFUL: { title: 'Repayment successful', body: 'We received your repayment of ₹{{amount}}.' },
  PAYMENT_FAILED: { title: 'Payment failed', body: 'Your payment of ₹{{amount}} could not be completed.' },
  REFERRAL_REGISTERED: { title: 'Your friend joined RupayAid', body: '{{name}} registered with your referral code.' },
  REFERRAL_SUCCESSFUL: {
    title: 'Your referral was successful',
    body: '{{name}} met the referral conditions. Your reward will be credited by RupayAid.',
  },
  REFERRAL_REWARD_CREDITED: { title: 'Referral reward credited', body: '₹{{amount}} has been credited to your wallet for referring {{name}}.' },
  COMMISSION_PAID: { title: 'Commission paid', body: '₹{{amount}} commission has been paid to your bank account.' },
  REPAYMENT_OVERDUE: {
    title: 'EMI overdue',
    body: 'Installment {{installmentNumber}} of ₹{{amount}} was due on {{dueDate}}. Pay now to avoid further charges.',
  },
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: NotificationQueueService,
    private readonly config: ConfigService,
    @Optional() private readonly push?: PushDevicesService,
  ) {}

  /**
   * Persists delivery records before enqueueing. Awaiting this method never waits
   * for Digimiles or Resend; provider calls happen in the worker.
   */
  async publish(input: PublishInput) {
    const user = await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: { email: true, phoneNumber: true, notificationPreferences: true },
    });
    if (!user) throw new NotFoundException('Notification recipient not found');
    const variables = input.variables || {};
    const records = [];
    const category = CATEGORY[input.eventType];
    const prefs = category ? parseNotificationPreferences(user.notificationPreferences)[category] : null;
    const channels: Array<'INAPP' | 'SMS' | 'EMAIL' | 'PUSH'> = [...ROUTES[input.eventType]];
    if (!PUSH_EXCLUDED.includes(input.eventType) && (await this.push?.canReach(input.userId))) channels.push('PUSH');
    for (const type of channels) {
      // In-app always delivers; OTP and password reset ignore preferences (category null).
      if (prefs && ((type === 'SMS' && !prefs.sms) || (type === 'EMAIL' && !prefs.email))) continue;
      const destination =
        input.destination || (type === 'SMS' ? user.phoneNumber : type === 'EMAIL' ? user.email : undefined);
      if ((type === 'SMS' || type === 'EMAIL') && !destination) continue;
      const slug = `${input.eventType.toLowerCase()}_${type.toLowerCase()}`;
      const template = await this.prisma.notificationTemplate.findUnique({ where: { slug } });
      const title = render(template?.titleTemplate || COPY[input.eventType].title, variables);
      const body = render(template?.bodyTemplate || COPY[input.eventType].body, variables);
      const encryptedVariables =
        input.eventType === 'OTP'
          ? sealVariables(variables, this.payloadSecret())
          : undefined;
      const dedupeKey = input.dedupeKey ? `${input.dedupeKey}:${type}` : undefined;
      try {
        const record = await this.prisma.notification.create({
          data: {
            userId: input.userId,
            templateId: template?.id || null,
            dedupeKey,
            type,
            eventType: input.eventType,
            status: 'QUEUED',
            title,
            body: input.eventType === 'OTP' ? 'Your one-time password was requested.' : body,
            channel: type === 'INAPP' ? 'ADMIN_NOTIFY' : type,
            data: {
              destination,
              variables: input.eventType === 'OTP' ? undefined : variables,
              encryptedVariables,
              workerBody:
                input.eventType === 'OTP'
                  ? 'Your one-time password was requested.'
                  : body,
            } as never,
            referenceId: input.referenceId,
          } as never,
        });
        records.push(record);
        void this.queue.enqueue(record.id).catch((error: unknown) => {
          this.logger.error(
            `Could not enqueue notification ${record.id}: ${
              error instanceof Error ? error.message : 'queue unavailable'
            }`,
          );
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
          throw error;
        }
      }
    }
    return records;
  }

  /** Compatibility entry point; all delivery still goes through the queue. */
  async send(data: {
    userId?: string;
    templateSlug?: string;
    type: string;
    title: string;
    body: string;
    channel?: string;
    data?: Record<string, unknown>;
    priority?: string;
    referenceId?: string;
  }) {
    if (!data.userId) throw new NotFoundException('Notification recipient not found');
    const template = data.templateSlug
      ? await this.prisma.notificationTemplate.findUnique({ where: { slug: data.templateSlug } })
      : null;
    const type = data.type as 'INAPP' | 'SMS' | 'EMAIL';
    if (!['INAPP', 'SMS', 'EMAIL'].includes(type)) {
      throw new BadRequestException('Unsupported notification type');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: data.userId },
      select: { email: true, phoneNumber: true },
    });
    if (!user) throw new NotFoundException('Notification recipient not found');
    const destination = type === 'SMS' ? user.phoneNumber : type === 'EMAIL' ? user.email : undefined;
    const record = await this.prisma.notification.create({
      data: {
        userId: data.userId,
        templateId: template?.id || null,
        type,
        eventType: data.templateSlug?.toUpperCase() || 'ADMIN_MESSAGE',
        status: 'QUEUED',
        title: data.title,
        body: data.body,
        channel: type === 'INAPP' ? 'ADMIN_NOTIFY' : type,
        data: { destination, variables: data.data || {}, workerBody: data.body } as never,
        priority: data.priority || 'normal',
        referenceId: data.referenceId,
      } as never,
    });
    void this.queue.enqueue(record.id).catch((error: unknown) => {
      this.logger.error(`Could not enqueue notification ${record.id}: ${String(error)}`);
    });
    return record;
  }

  async findByUser(userId: string, page = 1, limit = 20) {
    page = Math.max(1, page || 1);
    limit = Math.min(100, Math.max(1, limit || 20));
    const skip = (page - 1) * limit;
    const where = { userId, type: 'INAPP' as const, NOT: { eventType: { startsWith: STAFF_EVENT_PREFIX } } };
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...where, readAt: null } as never }),
    ]);

    return {
      data: rows.map(customerView),
      unreadCount,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async markAsRead(id: string, userId: string) {
    const record = await this.prisma.notification.findFirst({
      where: { id, userId, type: 'INAPP', NOT: { eventType: { startsWith: STAFF_EVENT_PREFIX } } },
    });
    if (!record) throw new NotFoundException('Notification not found');
    const updated = await this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() } as never,
    });
    return customerView(updated);
  }

  async markAllAsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, type: 'INAPP', readAt: null, NOT: { eventType: { startsWith: STAFF_EVENT_PREFIX } } } as never,
      data: { readAt: new Date() } as never,
    });
    return { updated: result.count };
  }

  /** One in-app row per active admin. dedupeKey makes repeated triggers harmless. */
  async notifyStaff(input: {
    event: StaffNotificationEvent;
    title: string;
    body: string;
    link?: string;
    referenceId?: string;
    dedupeKey: string;
  }) {
    try {
      const admins = await this.prisma.adminUser.findMany({ where: { status: 'ACTIVE' }, select: { userId: true } });
      if (!admins.length) return 0;
      const result = await this.prisma.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.userId,
          dedupeKey: `staff:${input.dedupeKey}:${admin.userId}`,
          type: 'INAPP',
          eventType: `${STAFF_EVENT_PREFIX}${input.event}`,
          status: 'SENT',
          sentAt: new Date(),
          title: input.title,
          body: input.body,
          channel: 'ADMIN_NOTIFY',
          data: { link: input.link ?? null } as never,
          referenceId: input.referenceId,
        })) as never,
        skipDuplicates: true,
      });
      return result.count;
    } catch (error) {
      // Staff alerts must never break the customer action that triggered them.
      this.logger.error(`Staff notification ${input.event} failed: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    }
  }

  async findForStaff(adminUserId: string, page = 1, limit = 20) {
    page = Math.max(1, page || 1);
    limit = Math.min(100, Math.max(1, limit || 20));
    const where = { userId: adminUserId, type: 'INAPP' as const, eventType: { startsWith: STAFF_EVENT_PREFIX } };
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...where, readAt: null } }),
    ]);
    const requests = await this.fundsRequests(rows);
    return {
      data: rows.map((row) => ({
        ...customerView(row),
        ...(requests.get(row.referenceId ?? '') ?? {}),
        type: (row.eventType || '').slice(STAFF_EVENT_PREFIX.length),
        link: ((row.data as { link?: string } | null)?.link) ?? null,
      })),
      unreadCount,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /** Current names and amounts for funds alerts, so rows saved with the older wording read the same way. */
  private async fundsRequests(rows: Array<{ eventType: string | null; referenceId: string | null }>) {
    const ids = rows
      .filter((row) => row.eventType === `${STAFF_EVENT_PREFIX}FUNDS_REQUEST` && row.referenceId)
      .map((row) => row.referenceId as string);
    if (!ids.length) return new Map<string, { title: string; body: string; applicationNumber: string }>();
    const loans = await this.prisma.loanApplication.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        applicationNumber: true,
        amountRequested: true,
        user: { select: { firstName: true, lastName: true } },
      },
    });
    return new Map(
      loans.map((loan) => [
        loan.id,
        {
          title: `New funds request · ${loan.applicationNumber}`,
          body: fundsRequestAlert(loan.user, loan.amountRequested),
          applicationNumber: loan.applicationNumber,
        },
      ]),
    );
  }

  async markStaffRead(id: string, adminUserId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId: adminUserId, eventType: { startsWith: STAFF_EVENT_PREFIX }, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  async markAllStaffRead(adminUserId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId: adminUserId, eventType: { startsWith: STAFF_EVENT_PREFIX }, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  async getPreferences(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { notificationPreferences: true } });
    if (!user) throw new NotFoundException('Customer not found');
    return parseNotificationPreferences(user.notificationPreferences);
  }

  async updatePreferences(userId: string, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Preferences must be an object of categories.');
    }
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (!NOTIFICATION_CATEGORIES.includes(key as NotificationCategory)) {
        throw new BadRequestException(`Unknown notification category: ${key}`);
      }
      const row = value as Record<string, unknown> | null;
      if (!row || typeof row !== 'object' || Object.entries(row).some(([k, v]) => !['email', 'sms'].includes(k) || typeof v !== 'boolean')) {
        throw new BadRequestException(`Use true/false for email and sms in ${key}.`);
      }
    }
    const next = parseNotificationPreferences({ ...(await this.getPreferences(userId)), ...(input as object) });
    await this.prisma.user.update({ where: { id: userId }, data: { notificationPreferences: next as never } });
    return next;
  }

  @Cron('0 30 9 * * *', { timeZone: 'Asia/Kolkata' })
  async enqueueOverdueReminders() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const overdue = await this.prisma.repaymentSchedule.findMany({
      where: { dueDate: { lt: today }, status: { in: ['SCHEDULED', 'PARTIALLY_PAID', 'PAST_DUE'] } },
      include: { loanApplication: { select: { userId: true, applicationNumber: true } } },
      take: 500,
    });
    for (const item of overdue) {
      const outstanding = new Prisma.Decimal(item.totalAmount).minus(item.paidAmount);
      if (outstanding.lte(0)) continue;
      // One reminder per installment per week keeps it useful without spamming.
      const week = Math.floor(today.getTime() / (7 * 24 * 60 * 60 * 1000));
      await this.publish({
        eventType: 'REPAYMENT_OVERDUE',
        userId: item.loanApplication.userId,
        referenceId: item.id,
        dedupeKey: `repayment-overdue:${item.id}:w${week}`,
        variables: {
          installmentNumber: item.sequence,
          amount: outstanding.toFixed(2),
          dueDate: item.dueDate.toLocaleDateString('en-IN'),
          applicationNumber: item.loanApplication.applicationNumber,
        },
      }).catch((error: unknown) => this.logger.error(`Overdue reminder failed: ${String(error)}`));
    }
  }

  async getTemplates() {
    return this.prisma.notificationTemplate.findMany({ where: { isActive: true } });
  }

  async createTemplate(data: {
    slug: string;
    channel: string;
    titleTemplate: string;
    bodyTemplate: string;
    subjectTemplate?: string;
  }) {
    return this.prisma.notificationTemplate.upsert({
      where: { slug: data.slug },
      create: {
        slug: data.slug,
        channel: data.channel as never,
        titleTemplate: data.titleTemplate,
        bodyTemplate: data.bodyTemplate,
        subjectTemplate: data.subjectTemplate,
        isActive: true,
      },
      update: {
        titleTemplate: data.titleTemplate,
        bodyTemplate: data.bodyTemplate,
      },
    });
  }

  @Cron('0 */5 * * * *')
  async recoverQueuedNotifications() {
    await this.queue.recoverQueued();
  }

  @Cron('0 0 9 * * *', { timeZone: 'Asia/Kolkata' })
  async enqueueRepaymentDueReminders() {
    const now = new Date();
    const until = new Date(now.getTime() + 24 * 60 * 60 * 1_000);
    const schedules = await this.prisma.repaymentSchedule.findMany({
      where: {
        dueDate: { gte: now, lte: until },
        status: { in: ['SCHEDULED', 'PARTIALLY_PAID'] },
      },
      include: {
        loanApplication: { select: { userId: true, applicationNumber: true } },
      },
    });
    for (const item of schedules) {
      const outstanding = new Prisma.Decimal(item.totalAmount).minus(item.paidAmount);
      if (outstanding.lte(0)) continue;
      await this.publish({
        eventType: 'REPAYMENT_DUE',
        userId: item.loanApplication.userId,
        referenceId: item.id,
        dedupeKey: `repayment-due:${item.id}:${item.dueDate.toISOString().slice(0, 10)}`,
        variables: {
          installmentNumber: item.sequence,
          amount: outstanding.toFixed(2),
          dueDate: item.dueDate.toLocaleDateString('en-IN'),
          applicationNumber: item.loanApplication.applicationNumber,
        },
      });
    }
  }

  private payloadSecret() {
    return (
      this.config.get<string>('NOTIFICATION_PAYLOAD_SECRET') ||
      this.config.get<string>('JWT_SECRET') ||
      'development-notification-secret'
    );
  }
}

export function fundsRequestAlert(
  person: { firstName: string; lastName: string } | null,
  amount: Prisma.Decimal | number | string,
) {
  const name = [person?.firstName, person?.lastName].filter(Boolean).join(' ').trim() || 'A customer';
  return `${name} has submitted a funds application for ₹${Number(amount).toLocaleString('en-IN')} – Waiting for Review.`;
}

function render(template: string, variables: Record<string, unknown>) {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) =>
    String(variables[key] ?? ''),
  ).trim();
}

function customerView(record: {
  id: string;
  eventType?: string | null;
  status: string;
  title: string | null;
  body: string | null;
  referenceId: string | null;
  createdAt: Date;
  readAt?: Date | null;
}) {
  return {
    id: record.id,
    type: record.eventType || 'UPDATE',
    title: record.title,
    body: record.body,
    referenceId: record.referenceId,
    deliveryStatus: record.status,
    readAt: record.readAt || null,
    isRead: Boolean(record.readAt),
    createdAt: record.createdAt,
  };
}

