import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, type LoanProduct } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { EligibilityService } from '../eligibility/eligibility.service';
import { LoanProductsService, parseDurationOptions } from '../loan-products/loan-products.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateLoanApplicationDto, UpdateLoanApplicationDto } from './dto/loan-application.dto';
import {
  assertTransition,
  canTransition,
  OPEN_STATES,
  ACTIVE_LOAN_STATES,
} from './loan-application.state';
import { estimateFlatInterest, quoteRepayment, type RepaymentFrequency } from './interest-calculator';
import { summarizeSchedule } from './repayment-schedule';
import { fundsRequestAlert, NotificationsService } from '../notifications/notifications.service';
import { countSuccessfulReferrals, customerFundsLimit, fundsLimitBlockReason } from '../referrals/referral-tiers';
import { KYC_REQUIRED_FOR_FUNDS_MESSAGE, kycFundsGate } from '../kyc/kyc-funds-gate';

const STAFF_ROLES = ['ADMIN', 'UNDERWRITER'];
const CUSTOMER_PRODUCT = {
  id: true,
  name: true,
  description: true,
  minAmount: true,
  maxAmount: true,
  minTenureMonths: true,
  maxTenureMonths: true,
  baseInterestRate: true,
} as const;

@Injectable()
export class LoansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibility: EligibilityService,
    private readonly loanProducts: LoanProductsService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async createApplication(
    userId: string,
    data: CreateLoanApplicationDto,
    extras?: { ip?: string; idempotencyKey?: string },
  ) {
    const idempotencyKey = extras?.idempotencyKey || data.idempotencyKey;
    if (idempotencyKey) {
      const replay = await this.prisma.loanApplication.findUnique({
        where: { idempotencyKey } as never,
      });
      if (replay) {
        if (replay.userId !== userId) {
          throw new ConflictException('Unable to create application');
        }
        return this.toCustomerView(await this.loadOwned(replay.id, userId));
      }
    }

    const open = await this.prisma.loanApplication.findFirst({
      where: { userId, status: { in: OPEN_STATES as never[] } },
      orderBy: { createdAt: 'desc' },
    });
    if (open) {
      if (open.status === 'DRAFT' && open.loanProductId === data.loanProductId) {
        return this.updateApplication(open.id, userId, {
          amountRequested: data.amountRequested,
          tenureMonths: data.tenureMonths,
          repaymentFrequency: data.repaymentFrequency,
        });
      }
      const active = (ACTIVE_LOAN_STATES as readonly string[]).includes(String(open.status));
      throw new ConflictException(
        active
          ? 'You already have an active funds account. Finish repaying it before requesting new funds.'
          : 'You already have an open funds request. Finish or cancel it before submitting another.',
      );
    }

    await this.assertKycReady(userId);
    const product = await this.requireOfferedProduct(data.loanProductId);
    const frequency = this.resolveFrequency(product, data.repaymentFrequency);
    this.assertAmountAndTenure(product, data.amountRequested, data.tenureMonths, frequency);
    await this.assertReferralLimit(userId, data.amountRequested);
    const quotes = this.quote(product, data.amountRequested, data.tenureMonths, frequency);

    const created = await this.prisma.$transaction(async (tx) => {
      const applicationNumber = await this.allocateNumber(tx);
      const app = await tx.loanApplication.create({
        data: {
          applicationNumber,
          userId,
          createdById: userId,
          loanProductId: product.id,
          amountRequested: quotes.amountRequested,
          tenureMonths: data.tenureMonths,
          repaymentFrequency: frequency,
          interestRate: quotes.interestRate,
          status: 'DRAFT',
          currentState: 'DRAFT',
          ipAddress: extras?.ip,
          idempotencyKey: idempotencyKey || null,
          metadata: {
            costBreakdown: quotes.costBreakdown,
            purpose: data.purpose || null,
            employmentType: data.employmentType || null,
            monthlyIncome: data.monthlyIncome ?? null,
          },
        } as never,
      });
      await tx.loanApplicationStateEvent.create({
        data: {
          loanApplicationId: app.id,
          fromState: 'NONE',
          toState: 'DRAFT',
          changedByUserId: userId,
          reason: 'Application draft created',
        },
      });
      return app;
    });

    await this.audit.log({
      actionType: 'LOAN_STATUS_CHANGED',
      entityType: 'LoanApplication',
      entityId: created.id,
      eventCategory: 'LOAN',
      changedById: userId,
      changedForUserId: userId,
      message: 'Loan application draft created',
      ipAddress: extras?.ip,
      metadata: { status: 'DRAFT', applicationNumber: created.applicationNumber },
    });

    return this.toCustomerView(await this.loadOwned(created.id, userId));
  }

  async updateApplication(
    id: string,
    userId: string,
    data: UpdateLoanApplicationDto,
    ip?: string,
  ) {
    const app = await this.loadOwned(id, userId);
    if (data.status && data.status !== 'CANCELLED') {
      throw new BadRequestException('Customers cannot change the application to that status');
    }
    if (data.status === 'CANCELLED') {
      return this.transitionOwned(app, 'CANCELLED', userId, 'customer', 'Cancelled by customer', ip);
    }
    if (app.status !== 'DRAFT') {
      throw new BadRequestException('Only a draft application can be updated');
    }
    const product = await this.requireOfferedProduct(data.loanProductId || app.loanProductId);
    const amount = data.amountRequested ?? Number(app.amountRequested);
    const tenure = data.tenureMonths ?? app.tenureMonths;
    const frequency = this.resolveFrequency(
      product,
      data.repaymentFrequency ?? (app as unknown as { repaymentFrequency?: RepaymentFrequency }).repaymentFrequency,
    );
    this.assertAmountAndTenure(product, amount, tenure, frequency);
    await this.assertReferralLimit(userId, amount);
    const quotes = this.quote(product, amount, tenure, frequency);

    await this.prisma.loanApplication.update({
      where: { id: app.id },
      data: {
        loanProductId: product.id,
        amountRequested: quotes.amountRequested,
        tenureMonths: tenure,
        repaymentFrequency: frequency,
        interestRate: quotes.interestRate,
        metadata: {
          ...asRecord(app.metadata),
          costBreakdown: quotes.costBreakdown,
          purpose: data.purpose ?? asRecord(app.metadata).purpose ?? null,
          employmentType: data.employmentType ?? asRecord(app.metadata).employmentType ?? null,
          monthlyIncome: data.monthlyIncome ?? asRecord(app.metadata).monthlyIncome ?? null,
        } as never,
      },
    });

    await this.audit.log({
      actionType: 'LOAN_STATUS_CHANGED',
      entityType: 'LoanApplication',
      entityId: app.id,
      eventCategory: 'LOAN',
      changedById: userId,
      changedForUserId: userId,
      message: 'Loan application draft updated',
      ipAddress: ip,
    });

    return this.toCustomerView(await this.loadOwned(id, userId));
  }

  async submitApplication(id: string, userId: string, extras?: { ip?: string; idempotencyKey?: string }) {
    const app = await this.loadOwned(id, userId);
    const status = String(app.status);
    if (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'DISBURSEMENT_PENDING', 'DISBURSED', 'ACTIVE'].includes(status)) {
      return this.toCustomerView(app);
    }
    if (status !== 'DRAFT' && status !== 'ELIGIBILITY_CHECK') {
      throw new BadRequestException('This application cannot be submitted');
    }

    const product = await this.requireOfferedProduct(app.loanProductId);
    // Re-checked at submit so a draft saved before an admin settings change still obeys the current rules.
    const frequency = this.resolveFrequency(
      product,
      (app as unknown as { repaymentFrequency?: RepaymentFrequency }).repaymentFrequency,
    );
    this.assertAmountAndTenure(product, Number(app.amountRequested), app.tenureMonths, frequency);
    await this.assertKycReady(userId);
    await this.assertReferralLimit(userId, Number(app.amountRequested));

    const declared = asRecord(app.metadata);
    const eligibility = await this.eligibility.evaluate(userId, app.loanProductId, {
      monthlyIncome: declared.monthlyIncome != null ? Number(declared.monthlyIncome) : null,
      employmentType: typeof declared.employmentType === 'string' ? declared.employmentType : null,
    });
    await this.prisma.eligibilityEvaluation.update({
      where: { id: eligibility.reference },
      data: { loanApplicationId: app.id },
    }).catch(() => undefined);

    if (!eligibility.eligible) {
      throw new BadRequestException(eligibility.reason);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM loan_applications WHERE id = ${id} FOR UPDATE`;
      const current = await tx.loanApplication.findUnique({ where: { id } });
      if (!current || current.userId !== userId) {
        throw new NotFoundException('Loan application not found');
      }
      const currentStatus = String(current.status);
      if (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'DISBURSEMENT_PENDING', 'DISBURSED', 'ACTIVE'].includes(currentStatus)) {
        return;
      }
      if (currentStatus !== 'DRAFT' && currentStatus !== 'ELIGIBILITY_CHECK') {
        throw new BadRequestException('This application cannot be submitted');
      }

      const now = new Date();
      if (current.currentState === 'DRAFT') {
        assertTransition('DRAFT', 'ELIGIBILITY_CHECK', 'submit');
        await tx.loanApplicationStateEvent.create({
          data: {
            loanApplicationId: id,
            fromState: 'DRAFT',
            toState: 'ELIGIBILITY_CHECK',
            changedByUserId: userId,
            reason: 'Eligibility check passed',
            metadata: { eligibilityReference: eligibility.reference } as never,
          },
        });
      }
      assertTransition('ELIGIBILITY_CHECK', 'SUBMITTED', 'submit');
      await tx.loanApplication.update({
        where: { id },
        data: {
          status: 'SUBMITTED',
          currentState: 'SUBMITTED',
          submittedAt: current.submittedAt || now,
          idempotencyKey: extras?.idempotencyKey || (current as { idempotencyKey?: string }).idempotencyKey,
          metadata: {
            ...asRecord(current.metadata),
            eligibilityReference: eligibility.reference,
          },
        } as never,
      });
      await tx.loanApplicationStateEvent.create({
        data: {
          loanApplicationId: id,
          fromState: 'ELIGIBILITY_CHECK',
          toState: 'SUBMITTED',
          changedByUserId: userId,
          reason: 'Submitted by customer',
          metadata: { eligibilityReference: eligibility.reference } as never,
        },
      });
    });

    await this.audit.log({
      actionType: 'LOAN_STATUS_CHANGED',
      entityType: 'LoanApplication',
      entityId: app.id,
      eventCategory: 'LOAN',
      changedById: userId,
      changedForUserId: userId,
      message: 'Loan application submitted',
      ipAddress: extras?.ip,
      metadata: { status: 'SUBMITTED', eligibilityReference: eligibility.reference },
    });
    await this.notifications?.publish({
      eventType: 'LOAN_SUBMITTED',
      userId,
      referenceId: app.id,
      dedupeKey: `loan-submitted:${app.id}`,
      variables: { applicationNumber: app.applicationNumber },
    });
    const applicant = await this.prisma.user
      .findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } })
      .catch(() => null);
    await this.notifications?.notifyStaff({
      event: 'FUNDS_REQUEST',
      title: `New funds request · ${app.applicationNumber}`,
      body: fundsRequestAlert(applicant, app.amountRequested),
      link: `/admin/loans/${app.id}`,
      referenceId: app.id,
      dedupeKey: `funds-request:${app.id}`,
    });

    return this.toCustomerView(await this.loadOwned(id, userId));
  }

  async findMine(userId: string) {
    const rows = await this.prisma.loanApplication.findMany({
      where: { userId },
      include: { loanProduct: { select: CUSTOMER_PRODUCT }, stateEvents: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toCustomerView(row));
  }

  async getApplication(id: string, requesterId: string) {
    const app = await this.prisma.loanApplication.findUnique({
      where: { id },
      include: {
        loanProduct: true,
        stateEvents: { orderBy: { createdAt: 'asc' } },
        approvals: true,
        disbursements: true,
        repaymentSchedule: { orderBy: { sequence: 'asc' } },
        user: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    });
    if (!app) {
      throw new NotFoundException('Loan application not found');
    }
    const staff = await this.isStaff(requesterId);
    if (app.userId !== requesterId && !staff) {
      throw new NotFoundException('Loan application not found');
    }
    return staff ? app : this.toCustomerView(app);
  }

  async findById(id: string) {
    const app = await this.prisma.loanApplication.findUnique({
      where: { id },
      include: {
        loanProduct: true,
        stateEvents: { orderBy: { createdAt: 'asc' } },
        approvals: true,
        disbursements: true,
        repaymentSchedule: { orderBy: { sequence: 'asc' } },
        user: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    });
    if (!app) throw new NotFoundException('Loan application not found');
    return app;
  }

  async findByUser(userId: string) {
    return this.findMine(userId);
  }

  async listTrackedLoans(userId: string) {
    const rows = await this.prisma.loanApplication.findMany({
      where: { userId },
      include: TRACKING_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toTrackingView(row));
  }

  async getTrackedLoan(id: string, userId: string) {
    const app = await this.prisma.loanApplication.findUnique({
      where: { id },
      include: TRACKING_INCLUDE,
    });
    if (!app || app.userId !== userId) {
      throw new NotFoundException('Loan not found');
    }
    return this.toTrackingView(app);
  }

  async getRepaymentSchedule(id: string, userId: string) {
    const app = await this.prisma.loanApplication.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        applicationNumber: true,
        repaymentSchedule: { orderBy: { sequence: 'asc' } },
      },
    });
    if (!app || app.userId !== userId) {
      throw new NotFoundException('Loan not found');
    }
    const summary = summarizeSchedule(app.repaymentSchedule);
    return {
      loanId: app.id,
      applicationNumber: app.applicationNumber,
      nextPayment: summary.nextPayment,
      totals: summary.totals,
      installments: summary.installments,
    };
  }

  async findAll(page = 1, limit = 10, status?: string) {
    const skip = (page - 1) * limit;
    const where = status ? { status: status as never } : {};

    const [applications, total] = await Promise.all([
      this.prisma.loanApplication.findMany({
        where,
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
          loanProduct: true,
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.loanApplication.count({ where }),
    ]);

    return {
      data: applications,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async transitionState(id: string, toState: string, changedById: string, reason?: string) {
    const app = await this.findById(id);
    return this.transitionOwned(app, toState, changedById, 'workflow', reason);
  }

  async approve(id: string, data: {
    approvedAmount: number;
    approvedTenure: number;
    approvedInterest: number;
    interestAmount?: number;
    repaymentFrequency?: RepaymentFrequency;
    requiresCustomerAcceptance?: boolean;
    reason?: string;
    approvedById: string;
    approvedByName: string;
  }) {
    const app = await this.findById(id);
    const needsAcceptance = Boolean(data.requiresCustomerAcceptance);
    const targetState = needsAcceptance ? 'REVISION_PENDING' : 'APPROVED';
    try {
      assertTransition(app.currentState, targetState, 'workflow');
    } catch {
      throw new BadRequestException(`Cannot move application to ${targetState} from ${app.currentState}`);
    }

    this.assertApprovalWithinProduct(app.loanProduct, data);

    const snapshot = this.buildSnapshotIfPossible({
      principal: data.approvedAmount,
      interestAmount: data.interestAmount,
      frequency: data.repaymentFrequency,
      installmentCount: data.approvedTenure,
    });

    const [approval] = await this.prisma.$transaction([
      this.prisma.loanApproval.create({
        data: {
          loanApplicationId: id,
          decision: 'APPROVED',
          approvedAmount: data.approvedAmount,
          approvedTenure: data.approvedTenure,
          approvedInterest: data.approvedInterest,
          approvedById: data.approvedById,
          approvedByName: data.approvedByName,
          reason: data.reason,
        },
      }),
      this.prisma.loanApplication.update({
        where: { id },
        data: {
          status: targetState as never,
          currentState: targetState,
          ...(data.repaymentFrequency ? { repaymentFrequency: data.repaymentFrequency as never } : {}),
          ...(snapshot
            ? {
                snapshotInterestAmount: snapshot.interestAmount,
                snapshotTotalPayable: snapshot.totalPayable,
                snapshotInstallmentAmount: snapshot.installmentAmount,
                // The duration fed to the calculator (days for ONE_TIME), so the schedule can be rebuilt exactly.
                snapshotInstallmentCount: data.approvedTenure,
                revisedTermsAcceptedAt: needsAcceptance ? null : new Date(),
              }
            : {}),
        } as never,
      }),
      this.prisma.loanApplicationStateEvent.create({
        data: {
          loanApplicationId: id,
          fromState: app.currentState,
          toState: targetState,
          changedByUserId: data.approvedById,
          reason: data.reason,
          ...(snapshot
            ? {
                metadata: {
                  interestAmount: snapshot.interestAmount.toFixed(2),
                  totalPayable: snapshot.totalPayable.toFixed(2),
                  installmentAmount: snapshot.installmentAmount.toFixed(2),
                  installmentCount: snapshot.installmentCount,
                  frequency: data.repaymentFrequency || 'MONTHLY',
                } as never,
              }
            : {}),
        },
      }),
    ]);

    await this.audit.log({
      actionType: 'LOAN_APPROVAL',
      entityType: 'LoanApplication',
      entityId: id,
      eventCategory: 'LOAN',
      changedById: data.approvedById,
      changedForUserId: app.userId,
      message: needsAcceptance
        ? 'Loan approved with revised terms; awaiting customer acceptance'
        : 'Loan application approved',
      metadata: snapshot
        ? {
            interestAmount: snapshot.interestAmount.toFixed(2),
            totalPayable: snapshot.totalPayable.toFixed(2),
            installmentAmount: snapshot.installmentAmount.toFixed(2),
            installmentCount: snapshot.installmentCount,
          }
        : undefined,
    });
    await this.notifications?.publish({
      eventType: needsAcceptance ? 'LOAN_REVISION_PENDING' : 'LOAN_APPROVED',
      userId: app.userId,
      referenceId: id,
      dedupeKey: `loan-${needsAcceptance ? 'revision-pending' : 'approved'}:${id}`,
      variables: {
        applicationNumber: app.applicationNumber,
        amount: new Prisma.Decimal(String(data.approvedAmount)).toFixed(2),
        totalPayable: snapshot ? snapshot.totalPayable.toFixed(2) : undefined,
      },
    });

    return approval;
  }

  /**
   * Returns the admin-decided repayment preview for a customer's own loan
   * application: snapshot totals, per-installment amount and the installment
   * schedule computed from the snapshot. Available from APPROVED onwards (and
   * REVISION_PENDING so the customer can see what they'd be accepting).
   */
  async getRepaymentPreview(id: string, userId: string) {
    const app = await this.prisma.loanApplication.findFirst({
      where: { id, userId },
      include: {
        approvals: { orderBy: { approvedAt: 'desc' } },
        repaymentSchedule: { orderBy: { sequence: 'asc' } },
      },
    });
    if (!app) throw new NotFoundException('Loan application not found');
    const raw = app as unknown as {
      snapshotInterestAmount?: Prisma.Decimal | null;
      snapshotTotalPayable?: Prisma.Decimal | null;
      snapshotInstallmentAmount?: Prisma.Decimal | null;
      snapshotInstallmentCount?: number | null;
      repaymentFrequency?: RepaymentFrequency;
      revisedTermsAcceptedAt?: Date | null;
    };
    if (raw.snapshotInterestAmount == null) {
      return {
        applicationId: app.id,
        applicationNumber: app.applicationNumber,
        status: app.status,
        currentState: app.currentState,
        ready: false,
        reason: 'Repayment terms are set once an admin approves your application.',
      };
    }
    const approval = app.approvals.find((row) => row.decision === 'APPROVED');
    const principal = new Prisma.Decimal(
      String(approval?.approvedAmount ?? app.amountRequested),
    );
    const frequency = raw.repaymentFrequency || 'MONTHLY';
    const installmentCount = raw.snapshotInstallmentCount ?? app.tenureMonths;
    const quote = quoteRepayment({
      principal,
      interestAmount: raw.snapshotInterestAmount,
      frequency,
      installmentCount,
    });
    return {
      applicationId: app.id,
      applicationNumber: app.applicationNumber,
      status: app.status,
      currentState: app.currentState,
      ready: true,
      requiresAcceptance: app.currentState === 'REVISION_PENDING',
      acceptedAt: raw.revisedTermsAcceptedAt || null,
      frequency,
      principal: principal.toFixed(2),
      interestAmount: quote.interestAmount.toFixed(2),
      totalPayable: quote.totalPayable.toFixed(2),
      installmentAmount: quote.installmentAmount.toFixed(2),
      installmentCount: quote.installmentCount,
      installments: quote.installments.map((inst) => ({
        sequence: inst.sequence,
        dueDate: inst.dueDate,
        amount: inst.amount.toFixed(2),
      })),
    };
  }

  async acceptRevisedTerms(id: string, userId: string, ip?: string) {
    const app = await this.loadOwned(id, userId);
    if (app.currentState !== 'REVISION_PENDING') {
      throw new BadRequestException('There are no revised terms to accept for this loan');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.loanApplication.update({
        where: { id: app.id },
        data: {
          status: 'APPROVED',
          currentState: 'APPROVED',
          revisedTermsAcceptedAt: new Date(),
        } as never,
      });
      await tx.loanApplicationStateEvent.create({
        data: {
          loanApplicationId: app.id,
          fromState: 'REVISION_PENDING',
          toState: 'APPROVED',
          changedByUserId: userId,
          reason: 'Revised terms accepted by customer',
        },
      });
    });
    await this.audit.log({
      actionType: 'LOAN_STATUS_CHANGED',
      entityType: 'LoanApplication',
      entityId: app.id,
      eventCategory: 'LOAN',
      changedById: userId,
      changedForUserId: userId,
      message: 'Customer accepted revised loan terms',
      ipAddress: ip,
      metadata: { fromState: 'REVISION_PENDING', toState: 'APPROVED' },
    });
    return this.toCustomerView(await this.loadOwned(app.id, userId));
  }

  /**
   * Approval-time checks. The admin decides the repayment frequency and the
   * number of installments (or days, for a one-time repayment) when approving,
   * so the product's tenure range and enabled frequencies are not enforced here.
   */
  private assertApprovalWithinProduct(
    _product: unknown,
    data: {
      approvedTenure: number;
      interestAmount?: number;
      repaymentFrequency?: RepaymentFrequency;
    },
  ) {
    if (!Number.isInteger(data.approvedTenure) || data.approvedTenure < 1 || data.approvedTenure > 365) {
      throw new BadRequestException(
        data.repaymentFrequency === 'ONE_TIME'
          ? 'A one-time repayment must be due in 1 to 365 days.'
          : 'Installment count must be a whole number between 1 and 365.',
      );
    }
    if (data.interestAmount != null) {
      if (!Number.isFinite(data.interestAmount) || data.interestAmount < 0) {
        throw new BadRequestException('Interest amount must be a non-negative number.');
      }
    }
  }

  private buildSnapshotIfPossible(input: {
    principal: number;
    interestAmount?: number;
    frequency?: RepaymentFrequency;
    installmentCount: number;
  }) {
    if (input.interestAmount == null || !input.frequency) {
      return null;
    }
    const quote = quoteRepayment({
      principal: input.principal,
      interestAmount: input.interestAmount,
      frequency: input.frequency,
      installmentCount: input.installmentCount,
    });
    return quote;
  }

  async reject(id: string, data: { reason: string; rejectedById: string }) {
    const app = await this.findById(id);
    try {
      assertTransition(app.currentState, 'REJECTED', 'workflow');
    } catch {
      throw new BadRequestException(`Cannot reject application from ${app.currentState}`);
    }

    const [approval] = await this.prisma.$transaction([
      this.prisma.loanApproval.create({
        data: {
          loanApplicationId: id,
          decision: 'REJECTED',
          reason: data.reason,
          approvedById: data.rejectedById,
        },
      }),
      this.prisma.loanApplication.update({
        where: { id },
        data: { status: 'REJECTED', currentState: 'REJECTED' },
      }),
      this.prisma.loanApplicationStateEvent.create({
        data: {
          loanApplicationId: id,
          fromState: app.currentState,
          toState: 'REJECTED',
          changedByUserId: data.rejectedById,
          reason: data.reason,
        },
      }),
    ]);

    await this.audit.log({
      actionType: 'LOAN_APPROVAL',
      entityType: 'LoanApplication',
      entityId: id,
      eventCategory: 'LOAN',
      changedById: data.rejectedById,
      changedForUserId: app.userId,
      message: 'Loan application rejected',
    });
    await this.notifications?.publish({
      eventType: 'LOAN_REJECTED',
      userId: app.userId,
      referenceId: id,
      dedupeKey: `loan-rejected:${id}`,
      variables: { applicationNumber: app.applicationNumber, reason: data.reason },
    });

    return approval;
  }

  async ensureRepaymentSchedule(loanApplicationId: string) {
    const app = await this.findById(loanApplicationId);
    if (app.repaymentSchedule.length > 0) {
      return app.repaymentSchedule;
    }
    const productFlag = (app.loanProduct as unknown as { isRepaymentEnabled?: boolean }).isRepaymentEnabled;
    if (productFlag === false) {
      return app.repaymentSchedule;
    }
    const approval = app.approvals.find((row) => row.decision === 'APPROVED');
    const principal = new Prisma.Decimal(String(approval?.approvedAmount ?? app.amountRequested));
    const tenure = approval?.approvedTenure ?? app.tenureMonths;
    const snapshotInterest = (app as unknown as { snapshotInterestAmount?: Prisma.Decimal | null })
      .snapshotInterestAmount;
    const snapshotCount = (app as unknown as { snapshotInstallmentCount?: number | null })
      .snapshotInstallmentCount;
    const frequency =
      ((app as unknown as { repaymentFrequency?: RepaymentFrequency }).repaymentFrequency as RepaymentFrequency) ||
      'MONTHLY';

    let rows: Array<{ sequence: number; dueDate: Date; principal: Prisma.Decimal; interest: Prisma.Decimal; total: Prisma.Decimal }>;
    if (snapshotInterest != null) {
      const count = snapshotCount ?? tenure;
      const quote = quoteRepayment({
        principal,
        interestAmount: snapshotInterest,
        frequency,
        installmentCount: count,
      });
      const perInstallmentInterest = quote.interestAmount.div(count).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      let interestRemaining = quote.interestAmount;
      let principalRemaining = quote.principal;
      rows = quote.installments.map((inst, idx) => {
        const isLast = idx === quote.installments.length - 1;
        const interest = isLast ? interestRemaining : perInstallmentInterest;
        const principalPortion = isLast ? principalRemaining : inst.amount.sub(interest);
        interestRemaining = interestRemaining.sub(interest);
        principalRemaining = principalRemaining.sub(principalPortion);
        return {
          sequence: inst.sequence,
          dueDate: inst.dueDate,
          principal: principalPortion,
          interest,
          total: inst.amount,
        };
      });
    } else {
      const annual = new Prisma.Decimal(String(approval?.approvedInterest ?? app.interestRate));
      rows = buildEqualInstallments(principal, annual, tenure, new Date());
    }

    await this.prisma.repaymentSchedule.createMany({
      data: rows.map((row) => ({
        loanApplicationId,
        sequence: row.sequence,
        dueDate: row.dueDate,
        principalPortion: row.principal,
        interestPortion: row.interest,
        totalAmount: row.total,
      })),
    });
    return this.findById(loanApplicationId).then((next) => next.repaymentSchedule);
  }

  async activateAfterDisbursement(id: string, actorId: string) {
    await this.ensureRepaymentSchedule(id);
    let app = await this.findById(id);
    for (const toState of ['DISBURSEMENT_PENDING', 'DISBURSED', 'ACTIVE'] as const) {
      if (canTransition(app.currentState, toState, 'workflow')) {
        await this.transitionOwned(app, toState, actorId, 'workflow', 'Disbursement completed');
        app = await this.findById(id);
      }
    }
    return app;
  }

  private async transitionOwned(
    app: { id: string; userId: string; currentState: string; status: string },
    toState: string,
    actorId: string,
    actor: 'customer' | 'submit' | 'workflow',
    reason?: string,
    ip?: string,
  ) {
    try {
      assertTransition(app.currentState, toState, actor);
    } catch {
      throw new BadRequestException(`Cannot move application from ${app.currentState} to ${toState}`);
    }
    await this.recordTransition(app.id, app.currentState, toState, actorId, actor, reason, ip);
    if (actor === 'workflow') {
      const updated = await this.findById(app.id);
      if (toState === 'APPROVED' || toState === 'REJECTED') {
        await this.notifications?.publish({
          eventType: toState === 'APPROVED' ? 'LOAN_APPROVED' : 'LOAN_REJECTED',
          userId: app.userId,
          referenceId: app.id,
          dedupeKey: `loan-${toState.toLowerCase()}:${app.id}`,
          variables: {
            applicationNumber: updated.applicationNumber,
            reason: reason || '',
          },
        });
      }
      return updated;
    }
    return this.toCustomerView(await this.loadOwned(app.id, app.userId));
  }

  private async recordTransition(
    id: string,
    fromState: string,
    toState: string,
    actorId: string,
    actor: 'customer' | 'submit' | 'workflow',
    reason?: string,
    ip?: string,
  ) {
    try {
      assertTransition(fromState, toState, actor);
    } catch {
      throw new BadRequestException(`Cannot move application from ${fromState} to ${toState}`);
    }
    await this.prisma.$transaction([
      this.prisma.loanApplication.update({
        where: { id },
        data: { status: toState as never, currentState: toState },
      }),
      this.prisma.loanApplicationStateEvent.create({
        data: {
          loanApplicationId: id,
          fromState,
          toState,
          changedByUserId: actorId,
          reason,
        },
      }),
    ]);
    await this.audit.log({
      actionType: 'LOAN_STATUS_CHANGED',
      entityType: 'LoanApplication',
      entityId: id,
      eventCategory: 'LOAN',
      changedById: actorId,
      message: `Loan application moved to ${toState}`,
      ipAddress: ip,
      metadata: { fromState, toState },
    });
  }

  private async loadOwned(id: string, userId: string) {
    const app = await this.prisma.loanApplication.findFirst({
      where: { id, userId },
      include: {
        loanProduct: { select: CUSTOMER_PRODUCT },
        stateEvents: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!app) {
      throw new NotFoundException('Loan application not found');
    }
    return app;
  }

  private async requireOfferedProduct(id: string) {
    const product = await this.prisma.loanProduct.findUnique({ where: { id } });
    if (!product || !this.loanProducts.isOfferedToCustomers(product)) {
      throw new NotFoundException('Loan product not found');
    }
    return product;
  }

  private resolveFrequency(product: LoanProduct, requested?: RepaymentFrequency | null): RepaymentFrequency {
    const allowed = this.allowedFrequencies(product);
    if (requested == null) return allowed[0];
    if (!allowed.includes(requested)) {
      throw new BadRequestException('Choose monthly, weekly or a number of days for repayment.');
    }
    return requested;
  }

  /** Customers always choose monthly EMIs, weekly EMIs or one payment after N days (ONE_TIME). */
  private allowedFrequencies(_product: LoanProduct): RepaymentFrequency[] {
    return ['MONTHLY', 'WEEKLY', 'ONE_TIME'];
  }

  private assertAmountAndTenure(
    product: LoanProduct,
    amount: number,
    tenure: number,
    frequency: RepaymentFrequency = 'MONTHLY',
  ) {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Enter a valid loan amount');
    }
    const min = Number(product.minAmount);
    const max = Number(product.maxAmount);
    if (amount < min || amount > max) {
      throw new BadRequestException(`Amount must be between ${min} and ${max}`);
    }
    const { min: tenureMin, max: tenureMax, unit } = durationBounds(product, frequency);
    if (!Number.isInteger(tenure) || tenure < tenureMin || tenure > tenureMax) {
      throw new BadRequestException(
        frequency === 'ONE_TIME'
          ? `A one-time repayment must be due in ${tenureMin} to ${tenureMax} days.`
          : `This product accepts between ${tenureMin} and ${tenureMax} installments.`,
      );
    }
    const options = parseDurationOptions(
      (product as unknown as { tenureOptionsConfig?: unknown }).tenureOptionsConfig,
      product.minTenureMonths ?? 1,
      product.maxTenureMonths ?? 365,
    )[frequency];
    if (options && !options.includes(tenure)) {
      throw new BadRequestException(`Choose one of the available durations: ${options.join(', ')} ${unit}.`);
    }
  }

  private quote(
    product: { baseInterestRate: Prisma.Decimal },
    amount: number,
    installments: number,
    frequency: RepaymentFrequency = 'MONTHLY',
  ) {
    const amountRequested = new Prisma.Decimal(String(amount));
    const interestRate = new Prisma.Decimal(product.baseInterestRate.toString());
    const estimatedInterest = estimateFlatInterest(amountRequested, interestRate, frequency, installments);
    const repayment = quoteRepayment({
      principal: amountRequested,
      interestAmount: estimatedInterest,
      frequency,
      installmentCount: installments,
    });
    return {
      amountRequested,
      interestRate,
      costBreakdown: {
        amount: amountRequested.toFixed(2),
        estimatedInterest: estimatedInterest.toFixed(2),
        totalPayable: repayment.totalPayable.toFixed(2),
        installmentAmount: repayment.installmentAmount.toFixed(2),
        installmentCount: repayment.installmentCount,
        frequency,
        interestRate: interestRate.toString(),
        tenureMonths: installments,
      },
    };
  }

  async deleteApplication(id: string, userId: string, ip?: string) {
    const app = await this.loadOwned(id, userId);
    const deletableStatuses = ['DRAFT', 'ELIGIBILITY_CHECK', 'CANCELLED', 'REJECTED'];
    if (!deletableStatuses.includes(String(app.status))) {
      throw new BadRequestException('Only draft, cancelled, or rejected applications can be deleted');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.loanApplicationStateEvent.deleteMany({ where: { loanApplicationId: id } });
      await tx.loanApplication.delete({ where: { id } });
    });
    await this.audit.log({
      actionType: 'LOAN_STATUS_CHANGED',
      entityType: 'LoanApplication',
      entityId: id,
      eventCategory: 'LOAN',
      changedById: userId,
      changedForUserId: userId,
      message: 'Loan application deleted by customer',
      ipAddress: ip,
      metadata: { status: app.status, applicationNumber: app.applicationNumber },
    });
    return { deleted: true };
  }

  async referralCountForUser(userId: string): Promise<number> {
    return countSuccessfulReferrals(this.prisma, userId);
  }

  private async assertKycReady(userId: string) {
    const { kycReady } = await kycFundsGate(this.prisma, userId);
    if (!kycReady) {
      throw new BadRequestException(KYC_REQUIRED_FOR_FUNDS_MESSAGE);
    }
  }

  /** The customer must qualify by referral code, and the amount may not exceed their limit. */
  private async assertReferralLimit(userId: string, amount: number) {
    const limit = await customerFundsLimit(this.prisma, userId);
    const blockReason = fundsLimitBlockReason(limit);
    if (blockReason) throw new BadRequestException(blockReason);
    if (amount <= limit.maxAmount) return;
    const count = limit.referralCount;
    throw new BadRequestException(
      `With ${count} successful referral${count === 1 ? '' : 's'} you can request up to ₹${limit.maxAmount.toLocaleString('en-IN')}.`,
    );
  }

  private async allocateNumber(tx: Prisma.TransactionClient) {
    const year = new Date().getFullYear();
    const prefix = `RA-${year}-`;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const count = await tx.loanApplication.count({
        where: { applicationNumber: { startsWith: prefix } },
      });
      const candidate = `${prefix}${String(count + 1 + attempt).padStart(6, '0')}`;
      const taken = await tx.loanApplication.findUnique({
        where: { applicationNumber: candidate },
        select: { id: true },
      });
      if (!taken) {
        return candidate;
      }
    }
    return `${prefix}${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  private async isStaff(userId: string) {
    const links = await this.prisma.usersOnRoles.findMany({
      where: { userId },
      include: { role: true },
    });
    return links.some((link) => STAFF_ROLES.includes(link.role.name));
  }

  private toCustomerView(app: {
    id: string;
    applicationNumber: string;
    status: string;
    currentState: string;
    amountRequested: Prisma.Decimal | string | number;
    tenureMonths: number;
    interestRate: Prisma.Decimal | string | number;
    submittedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    metadata?: unknown;
    loanProduct?: unknown;
    stateEvents?: Array<{ fromState: string; toState: string; reason: string | null; createdAt: Date }>;
  }) {
    const meta = asRecord(app.metadata);
    const product = app.loanProduct as
      | {
          id: string;
          name: string;
          description?: string | null;
          minAmount?: unknown;
          maxAmount?: unknown;
          minTenureMonths?: number;
          maxTenureMonths?: number;
        }
      | undefined;
    return {
      id: app.id,
      applicationNumber: app.applicationNumber,
      status: app.status,
      currentState: app.currentState,
      amountRequested: String(app.amountRequested),
      tenureMonths: app.tenureMonths,
      repaymentFrequency: (app as { repaymentFrequency?: RepaymentFrequency | null }).repaymentFrequency ?? 'MONTHLY',
      interestRate: String(app.interestRate),
      // The pre-approval estimate is internal; customers see terms only after RupayAid approves.
      costBreakdown: null,
      eligibilityReference: typeof meta.eligibilityReference === 'string' ? meta.eligibilityReference : null,
      submittedAt: app.submittedAt,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
      loanProduct: product
        ? {
            id: product.id,
            name: product.name,
            description: product.description,
            minAmount: product.minAmount != null ? String(product.minAmount) : undefined,
            maxAmount: product.maxAmount != null ? String(product.maxAmount) : undefined,
            minTenureMonths: product.minTenureMonths,
            maxTenureMonths: product.maxTenureMonths,
          }
        : null,
      timeline: (app.stateEvents || []).map((event) => ({
        fromState: event.fromState,
        toState: event.toState,
        reason: event.reason,
        createdAt: event.createdAt,
      })),
    };
  }

  private toTrackingView(app: {
    id: string;
    userId: string;
    applicationNumber: string;
    status: string;
    currentState: string;
    amountRequested: Prisma.Decimal | string | number;
    tenureMonths: number;
    interestRate: Prisma.Decimal | string | number;
    submittedAt: Date | null;
    createdAt: Date;
    metadata?: unknown;
    loanProduct?: { id: string; name: string; description?: string | null } | null;
    approvals?: Array<{
      decision: string;
      approvedAmount: Prisma.Decimal | string | number | null;
      approvedTenure: number | null;
      approvedAt: Date;
    }>;
    disbursements?: Array<{
      status: string;
      successAt: Date | null;
      amount: Prisma.Decimal | string | number;
      txRef?: string | null;
      providerReference?: string | null;
      beneficiaryAccount?: string | null;
    }>;
    repaymentSchedule?: Array<{
      id: string;
      sequence: number;
      dueDate: Date;
      principalPortion: Prisma.Decimal | string | number;
      interestPortion: Prisma.Decimal | string | number;
      penaltyPortion: Prisma.Decimal | string | number;
      totalAmount: Prisma.Decimal | string | number;
      paidAmount: Prisma.Decimal | string | number;
      status: string;
    }>;
    payments?: Array<{
      id: string;
      txRef: string | null;
      method: string;
      type: string;
      direction: string;
      status: string;
      amount: Prisma.Decimal | string | number;
      capturedAt: Date | null;
      createdAt: Date;
    }>;
    stateEvents?: Array<{ fromState: string; toState: string; reason: string | null; createdAt: Date }>;
    repaymentFrequency?: RepaymentFrequency | null;
  }) {
    const approval = (app.approvals || []).find((row) => row.decision === 'APPROVED') || app.approvals?.[0];
    const disbursed = (app.disbursements || []).find((row) => row.status === 'SUCCESS' && row.successAt);
    const latestDisbursement = (app.disbursements || [])[0];
    const schedule = app.repaymentSchedule || [];
    const summary = summarizeSchedule(schedule);
    const approvedAmount = approval?.approvedAmount ?? app.amountRequested;
    const tenure = approval?.approvedTenure ?? app.tenureMonths;
    return {
      id: app.id,
      applicationNumber: app.applicationNumber,
      status: app.status,
      loanProduct: app.loanProduct
        ? { id: app.loanProduct.id, name: app.loanProduct.name, description: app.loanProduct.description }
        : null,
      approvedAmount: String(approvedAmount),
      requestedAmount: String(app.amountRequested),
      tenureMonths: tenure,
      repaymentFrequency: app.repaymentFrequency || 'MONTHLY',
      interestRate: String(app.interestRate),
      applicationDate: app.submittedAt || app.createdAt,
      approvalDate: approval?.approvedAt || null,
      disbursementDate: disbursed?.successAt || null,
      disbursementStatus: latestDisbursement?.status || null,
      disbursementAmount: latestDisbursement ? String(latestDisbursement.amount) : null,
      disbursementReference: latestDisbursement?.txRef || latestDisbursement?.providerReference || null,
      disbursementAccount: latestDisbursement?.beneficiaryAccount?.slice(-4) || null,
      outstandingAmount: summary.totals.outstanding,
      nextRepayment: summary.nextPayment
        ? {
            dueDate: summary.nextPayment.dueDate,
            amount: summary.nextPayment.outstanding,
            paidAmount: summary.nextPayment.amountPaid,
            status: summary.nextPayment.status,
          }
        : null,
      schedule: summary.installments,
      paymentHistory: (app.payments || []).map((row) => ({
        id: row.id,
        reference: row.txRef,
        method: row.method,
        type: row.type,
        direction: row.direction,
        status: row.status,
        amount: String(row.amount),
        paidAt: row.capturedAt || row.createdAt,
      })),
      costBreakdown: null,
      timeline: (app.stateEvents || []).map((event) => ({
        fromState: event.fromState,
        toState: event.toState,
        // Only the rejection reason is meant for the customer; other reasons can be internal notes.
        reason: event.toState === 'REJECTED' ? event.reason : null,
        createdAt: event.createdAt,
      })),
    };
  }
}

const TRACKING_INCLUDE = {
  loanProduct: { select: { id: true, name: true, description: true } },
  stateEvents: {
    orderBy: { createdAt: 'asc' as const },
    select: { fromState: true, toState: true, reason: true, createdAt: true },
  },
  approvals: {
    orderBy: { approvedAt: 'desc' as const },
    select: { decision: true, approvedAmount: true, approvedTenure: true, approvedAt: true },
  },
  disbursements: {
    orderBy: { createdAt: 'desc' as const },
    select: {
      amount: true,
      status: true,
      successAt: true,
      txRef: true,
      providerReference: true,
      beneficiaryAccount: true,
    },
  },
  repaymentSchedule: { orderBy: { sequence: 'asc' as const } },
  payments: {
    orderBy: { createdAt: 'desc' as const },
    select: {
      id: true,
      txRef: true,
      method: true,
      type: true,
      direction: true,
      status: true,
      amount: true,
      capturedAt: true,
      createdAt: true,
    },
  },
} as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
}

function buildEqualInstallments(
  principal: Prisma.Decimal,
  annualRate: Prisma.Decimal,
  tenureMonths: number,
  start: Date,
) {
  const n = Math.max(1, tenureMonths);
  const yearly = annualRate.lte(1) ? annualRate : annualRate.div(100);
  const monthlyRate = yearly.div(12);
  let emi: Prisma.Decimal;
  if (monthlyRate.eq(0)) {
    emi = principal.div(n).toDecimalPlaces(2);
  } else {
    const factor = monthlyRate.plus(1).pow(n);
    emi = principal.mul(monthlyRate).mul(factor).div(factor.minus(1)).toDecimalPlaces(2);
  }

  const rows: Array<{ sequence: number; dueDate: Date; principal: Prisma.Decimal; interest: Prisma.Decimal; total: Prisma.Decimal }> =
    [];
  let remaining = principal;
  for (let i = 1; i <= n; i += 1) {
    const dueDate = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, start.getUTCDate()));
    const interest = remaining.mul(monthlyRate).toDecimalPlaces(2);
    let principalPortion = emi.minus(interest).toDecimalPlaces(2);
    if (i === n || principalPortion.gt(remaining)) {
      principalPortion = remaining.toDecimalPlaces(2);
    }
    const total = principalPortion.plus(interest).toDecimalPlaces(2);
    remaining = remaining.minus(principalPortion);
    rows.push({ sequence: i, dueDate, principal: principalPortion, interest, total });
  }
  return rows;
}

/** Allowed duration per frequency. Installment-based plans use the product range; ONE_TIME counts days (1–365). */
function durationBounds(
  product: { minTenureMonths?: number | null; maxTenureMonths?: number | null },
  frequency: RepaymentFrequency,
): { min: number; max: number; unit: string } {
  if (frequency === 'ONE_TIME') return { min: 1, max: 365, unit: 'days' };
  const unit = frequency === 'WEEKLY' ? 'weeks' : frequency === 'DAILY' ? 'days' : 'months';
  return { min: product.minTenureMonths ?? 1, max: product.maxTenureMonths ?? 365, unit };
}
