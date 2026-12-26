import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PaymentsService } from './payments.service';

function schedule() {
  return {
    id: 'sch-1',
    loanApplicationId: 'loan-1',
    sequence: 1,
    dueDate: new Date('2026-09-01'),
    principalPortion: new Prisma.Decimal('8000'),
    interestPortion: new Prisma.Decimal('1000'),
    penaltyPortion: new Prisma.Decimal('0'),
    totalAmount: new Prisma.Decimal('9000'),
    paidAmount: new Prisma.Decimal('0'),
    paidAt: null,
    status: 'SCHEDULED',
  };
}

function payment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay-1',
    userId: 'user-1',
    loanApplicationId: 'loan-1',
    scheduleId: 'sch-1',
    txRef: 'TXN-1',
    idempotencyKey: 'idem-1',
    method: 'UPI',
    type: 'EMI_REPAYMENT',
    amount: new Prisma.Decimal('9000'),
    currency: 'INR',
    status: 'PENDING',
    gateway: 'razorpay',
    gatewayRef: 'order_1',
    metadata: { installmentNumber: 1, keyId: 'rzp_test', amountMinor: '900000' },
    capturedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function harness() {
  const loans = [{ id: 'loan-1', userId: 'user-1', status: 'ACTIVE', currentState: 'ACTIVE', applicationNumber: 'RA-1' }];
  const stateEvents: Array<Record<string, unknown>> = [];
  const schedules = [schedule()];
  const payments: Array<Record<string, unknown>> = [];
  const webhookEvents: Array<Record<string, unknown>> = [];
  const repayments: Array<Record<string, unknown>> = [];
  const ledgerEntries: Array<Record<string, unknown>> = [];
  const ledgers = [
    { id: 'gl-cash', code: 'GL-003', currentBalance: new Prisma.Decimal(0) },
    { id: 'gl-recv', code: 'GL-001', currentBalance: new Prisma.Decimal(0) },
  ];

  const prisma = {
    payment: {
      findUnique: jest.fn(async ({ where }: { where: { id?: string; idempotencyKey?: string; txRef?: string } }) =>
        payments.find((row) => row.id === where.id || row.idempotencyKey === where.idempotencyKey || row.txRef === where.txRef) || null,
      ),
      findFirst: jest.fn(async ({ where }: { where: { scheduleId?: string; gatewayRef?: string } }) =>
        payments.find((row) => (where.scheduleId ? row.scheduleId === where.scheduleId : true) && (where.gatewayRef ? row.gatewayRef === where.gatewayRef : true)) || null,
      ),
      findMany: jest.fn(async ({ where }: { where: { userId: string } }) => payments.filter((row) => row.userId === where.userId)),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: 'pay-1', createdAt: new Date(), capturedAt: null, metadata: data.metadata, ...data };
        payments.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = payments.find((item) => item.id === where.id);
        if (!row) {
          return null;
        }
        Object.assign(row, data);
        return row;
      }),
    },
    loanApplication: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
        const row = loans.find((item) => item.id === where.id);
        return row ? { ...row } : null;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
        Object.assign(loans.find((row) => row.id === where.id) || {}, data),
      ),
    },
    loanApplicationStateEvent: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        stateEvents.push(data);
        return data;
      }),
    },
    repaymentSchedule: {
      findUnique: jest.fn(async ({ where }: { where: { id?: string; loanApplicationId_sequence?: { loanApplicationId: string; sequence: number } } }) => {
        if (where.id) {
          return schedules.find((row) => row.id === where.id) || null;
        }
        return schedules.find((row) => row.loanApplicationId === where.loanApplicationId_sequence?.loanApplicationId && row.sequence === where.loanApplicationId_sequence?.sequence) || null;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = schedules.find((item) => item.id === where.id);
        Object.assign(row || {}, data);
        return row;
      }),
      count: jest.fn(async ({ where }: { where: { loanApplicationId: string; status: { notIn: string[] } } }) =>
        schedules.filter((row) => row.loanApplicationId === where.loanApplicationId && !where.status.notIn.includes(row.status)).length,
      ),
    },
    repayment: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        repayments.push(data);
        return data;
      }),
    },
    paymentTransaction: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => data),
    },
    paymentWebhookEvent: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (webhookEvents.some((row) => row.eventId === data.eventId)) {
          const error = new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '5' });
          throw error;
        }
        webhookEvents.push(data);
        return data;
      }),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    ledger: {
      findUnique: jest.fn(async ({ where }: { where: { code: string } }) => ledgers.find((row) => row.code === where.code) || null),
      // Same refusal as the trg_deny_ledger_balance_update trigger in the real database.
      update: jest.fn(async () => {
        throw new Error('ledgers.currentBalance cannot be modified directly: use ledger_entries');
      }),
    },
    ledgerEntry: {
      findFirst: jest.fn(async () => ledgerEntries[ledgerEntries.length - 1] || null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        ledgerEntries.push(data);
        return data;
      }),
    },
    systemSetting: {
      findUnique: jest.fn(async () => null),
    },
    $queryRaw: jest.fn(async () => []),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma));

  const provider = {
    name: 'razorpay',
    createOrder: jest.fn(async () => ({
      provider: 'razorpay',
      orderId: 'order_1',
      keyId: 'rzp_test',
      amountMinor: '900000',
      currency: 'INR',
    })),
    verifyWebhook: jest.fn((body: string) => JSON.parse(body)),
    verifyCheckoutSignature: jest.fn(),
    fetchPayment: jest.fn(async () => ({
      providerPaymentId: 'rzp_pay_1',
      orderId: 'order_1',
      status: 'SUCCESS',
      amountMinor: '900000',
      method: 'card',
    })),
  };
  const audit = { log: jest.fn() };
  const notifications = { publish: jest.fn(), notifyStaff: jest.fn() };
  return {
    prisma,
    provider,
    payments,
    loans,
    stateEvents,
    audit,
    schedules,
    repayments,
    ledgerEntries,
    svc: new PaymentsService(
      prisma as never,
      provider as never,
      audit as never,
      notifications as never,
      { onInterestCollected: jest.fn(async () => null) } as never,
      { onMembershipPaid: jest.fn(async () => null) } as never,
    ),
  };
}

describe('PaymentsService', () => {
  it('creates a payment from backend outstanding and does not trust a client amount', async () => {
    const { svc, provider } = harness();
    const result = await svc.createCustomerPayment('user-1', { loanId: 'loan-1', installmentNumber: 1 });
    expect(result.amount).toBe('9000.00');
    expect(result.status).toBe('PENDING');
    expect(result.checkout?.orderId).toBe('order_1');
    expect(provider.createOrder).toHaveBeenCalledWith(expect.objectContaining({ amount: expect.anything() }));
  });

  it('hides another customer loan and installment', async () => {
    const { svc } = harness();
    await expect(svc.createCustomerPayment('intruder', { loanId: 'loan-1', installmentNumber: 1 })).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.getCustomerPayment('missing', 'user-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a fully paid installment', async () => {
    const { svc, schedules } = harness();
    schedules[0].paidAmount = new Prisma.Decimal('9000');
    schedules[0].status = 'PAID';
    await expect(svc.createCustomerPayment('user-1', { loanId: 'loan-1', installmentNumber: 1 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('settles a verified webhook once and ignores the duplicate', async () => {
    const { svc, payments, repayments, ledgerEntries, provider } = harness();
    payments.push(payment());
    provider.verifyWebhook.mockImplementation(() => ({
      eventId: 'evt_1',
      eventType: 'payment.captured',
      orderId: 'order_1',
      providerPaymentId: 'rzp_pay_1',
      status: 'SUCCESS',
      amountMinor: '900000',
    }));
    const first = await svc.handleProviderWebhook('{}', 'sig');
    expect(first).toMatchObject({ status: 'SUCCESS', paymentId: 'pay-1' });
    expect(repayments).toHaveLength(1);
    expect(ledgerEntries.length).toBeGreaterThan(0);
    expect(payments[0].status).toBe('SUCCESS');

    provider.verifyWebhook.mockImplementation(() => ({
      eventId: 'evt_1',
      eventType: 'payment.captured',
      orderId: 'order_1',
      status: 'SUCCESS',
      amountMinor: '900000',
    }));
    const second = await svc.handleProviderWebhook('{}', 'sig');
    expect(second).toMatchObject({ duplicate: true });
    expect(repayments).toHaveLength(1);
  });

  describe('closing the loan', () => {
    const captured = (eventId: string) => ({
      eventId,
      eventType: 'payment.captured',
      orderId: 'order_1',
      providerPaymentId: 'rzp_pay_1',
      status: 'SUCCESS',
      amountMinor: '900000',
    });

    it('closes the loan once when the last installment is paid', async () => {
      const { svc, payments, provider, loans, stateEvents, audit } = harness();
      payments.push(payment());
      provider.verifyWebhook.mockImplementation(() => captured('evt_1'));
      await svc.handleProviderWebhook('{}', 'sig');
      provider.verifyWebhook.mockImplementation(() => captured('evt_2'));
      await svc.handleProviderWebhook('{}', 'sig');
      expect(loans[0]).toMatchObject({ status: 'CLOSED', currentState: 'CLOSED' });
      expect(stateEvents).toEqual([expect.objectContaining({ fromState: 'ACTIVE', toState: 'CLOSED' })]);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'LOAN_STATUS_CHANGED', entityId: 'loan-1' }));
    });

    it.each(['SCHEDULED', 'PARTIALLY_PAID', 'PAST_DUE', 'DEFAULTED', 'WRITTEN_OFF'])(
      'keeps the loan active while another installment is %s',
      async (status) => {
        const { svc, payments, provider, loans, schedules, stateEvents } = harness();
        schedules.push({ ...schedule(), id: 'sch-2', sequence: 2, status });
        payments.push(payment());
        provider.verifyWebhook.mockImplementation(() => captured('evt_1'));
        await svc.handleProviderWebhook('{}', 'sig');
        expect(payments[0].status).toBe('SUCCESS');
        expect(loans[0].status).toBe('ACTIVE');
        expect(stateEvents).toHaveLength(0);
      },
    );
  });

  describe('verifyCustomerPayment', () => {
    const confirmation = { orderId: 'order_1', providerPaymentId: 'rzp_pay_1', signature: 'sig' };

    it('settles a signed, captured checkout payment and records the method', async () => {
      const { svc, payments, repayments } = harness();
      payments.push(payment());
      const result = await svc.verifyCustomerPayment('user-1', 'pay-1', confirmation);
      expect(result.status).toBe('SUCCESS');
      expect(payments[0].method).toBe('CARD');
      expect(repayments).toHaveLength(1);
    });

    it('rejects a tampered signature without touching the payment', async () => {
      const { svc, payments, provider, repayments } = harness();
      payments.push(payment());
      provider.verifyCheckoutSignature.mockImplementation(() => {
        throw new BadRequestException('Invalid payment signature');
      });
      await expect(svc.verifyCustomerPayment('user-1', 'pay-1', confirmation)).rejects.toBeInstanceOf(BadRequestException);
      expect(provider.fetchPayment).not.toHaveBeenCalled();
      expect(payments[0].status).toBe('PENDING');
      expect(repayments).toHaveLength(0);
    });

    it('hides another customer payment', async () => {
      const { svc, payments } = harness();
      payments.push(payment());
      await expect(svc.verifyCustomerPayment('intruder', 'pay-1', confirmation)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a confirmation for a different order', async () => {
      const { svc, payments } = harness();
      payments.push(payment());
      await expect(
        svc.verifyCustomerPayment('user-1', 'pay-1', { ...confirmation, orderId: 'order_other' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('leaves the payment pending while the provider has not captured it', async () => {
      const { svc, payments, provider, repayments } = harness();
      payments.push(payment());
      provider.fetchPayment.mockResolvedValueOnce({
        providerPaymentId: 'rzp_pay_1',
        orderId: 'order_1',
        status: 'PENDING',
        amountMinor: '900000',
        method: 'upi',
      });
      const result = await svc.verifyCustomerPayment('user-1', 'pay-1', confirmation);
      expect(result.status).toBe('PENDING');
      expect(repayments).toHaveLength(0);
    });

    it('marks the payment disputed when the captured amount differs', async () => {
      const { svc, payments, provider, repayments } = harness();
      payments.push(payment());
      provider.fetchPayment.mockResolvedValueOnce({
        providerPaymentId: 'rzp_pay_1',
        orderId: 'order_1',
        status: 'SUCCESS',
        amountMinor: '100',
        method: 'upi',
      });
      const result = await svc.verifyCustomerPayment('user-1', 'pay-1', confirmation);
      expect(result.status).toBe('DISPUTED');
      expect(repayments).toHaveLength(0);
    });

    it('does not settle twice when the webhook arrives after checkout confirmation', async () => {
      const { svc, payments, provider, repayments } = harness();
      payments.push(payment());
      await svc.verifyCustomerPayment('user-1', 'pay-1', confirmation);
      provider.verifyWebhook.mockImplementation(() => ({
        eventId: 'evt_late',
        eventType: 'payment.captured',
        orderId: 'order_1',
        providerPaymentId: 'rzp_pay_1',
        status: 'SUCCESS',
        amountMinor: '900000',
      }));
      const webhook = await svc.handleProviderWebhook('{}', 'sig');
      expect(webhook).toMatchObject({ duplicate: true });
      expect(repayments).toHaveLength(1);
    });
  });
});

 it('does not reissue a provider order for an existing in-flight payment', async () => {
  const h = harness();
  h.payments.push(payment({ status: 'INITIATED', gatewayRef: null }));
  await h.svc.createCustomerPayment('user-1', { loanId: 'loan-1', installmentNumber: 1 });
  expect(h.provider.createOrder).not.toHaveBeenCalled();
 });
 it('keeps an ambiguous provider write reserved for reconciliation', async () => {
  const { ProviderTransportError } = await import('../../common/http/bounded-fetch');
  const h = harness();
  h.provider.createOrder.mockRejectedValueOnce(new ProviderTransportError());
  await expect(h.svc.createCustomerPayment('user-1', { loanId: 'loan-1', installmentNumber: 1 })).rejects.toThrow('outcome may be unknown');
  expect(h.payments[0].status).toBe('AWAITING_CONFIRMATION');
  await h.svc.createCustomerPayment('user-1', { loanId: 'loan-1', installmentNumber: 1 });
  expect(h.provider.createOrder).toHaveBeenCalledTimes(1);
 });
