import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DisbursementStatus, Prisma } from '@prisma/client';
import { encryptField } from '../../common/crypto/field-encryption';
import { PrismaService } from '../prisma/prisma.service';
import { approvedBankDetails, beneficiaryBlockReason, LIVE_PAYOUT_STATUSES, readAccountNumber } from './beneficiary';
import { NotificationsService } from '../notifications/notifications.service';
import { ReferralsService } from '../referrals/referrals.service';

const PAYABLE_STATES = ['APPROVED', 'DISBURSEMENT_PENDING'];
/** A finished payout stays finished; only a completed one can later be reversed or refunded. */
const FINAL_STATUSES: DisbursementStatus[] = ['FAILED', 'CANCELLED', 'REVERSED', 'REFUNDED', 'RECALLED'];
const AFTER_SUCCESS: DisbursementStatus[] = ['REVERSED', 'REFUNDED', 'RECALLED'];

@Injectable()
export class DisbursementsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly referrals?: ReferralsService,
  ) {}

  async initiate(loanApplicationId: string, data: {
    amount: number;
    method: string;
    /** Only checked against the KYC account; it never decides where money goes. */
    beneficiaryAccount?: string;
    initiatedBy: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      // Two admins pressing Pay together queue here, so the second sees the first one's payout.
      await tx.$queryRaw`SELECT id FROM loan_applications WHERE id = ${loanApplicationId} FOR UPDATE`;
      const loan = await tx.loanApplication.findUnique({
        where: { id: loanApplicationId },
        include: { approvals: { where: { decision: 'APPROVED' }, orderBy: { approvedAt: 'desc' }, take: 1 } },
      });
      if (!loan) throw new NotFoundException('Loan application not found');
      if (!PAYABLE_STATES.includes(loan.currentState)) {
        throw new BadRequestException(`Cannot disburse a loan in ${loan.currentState}`);
      }
      const existing = await tx.loanDisbursement.findFirst({
        where: { loanApplicationId, status: { in: [...LIVE_PAYOUT_STATUSES] } },
        select: { status: true },
      });
      if (existing) {
        throw new ConflictException(
          existing.status === 'SUCCESS'
            ? 'This application has already been paid.'
            : 'A payout for this application is already in progress. Mark it paid or failed first.',
        );
      }
      const approved = loan.approvals[0]?.approvedAmount ?? loan.amountRequested;
      const amount = new Prisma.Decimal(String(data.amount));
      if (!amount.equals(approved)) {
        throw new BadRequestException(`The payout must be the approved amount, ₹${Number(approved).toLocaleString('en-IN')}.`);
      }
      const details = await approvedBankDetails(tx as never, loan.userId);
      const blocked = beneficiaryBlockReason(details);
      const account = blocked ? null : readAccountNumber(details);
      if (blocked || !details || !account) {
        throw new BadRequestException(blocked ?? 'The bank account number could not be read.');
      }
      if (data.beneficiaryAccount && data.beneficiaryAccount !== account) {
        throw new BadRequestException("The account number does not match the customer's verified bank account.");
      }
      return tx.loanDisbursement.create({
        data: {
          loanApplicationId,
          amount,
          method: data.method as never,
          status: 'PENDING',
          beneficiaryName: details.accountHolderName,
          beneficiaryBankName: details.bankName,
          beneficiaryAccount: account.slice(-4),
          beneficiaryAccountEncrypted: encryptField(account, 'bank-account'),
          beneficiaryIfsc: details.ifsc,
          initiatedBy: data.initiatedBy,
        },
      });
    });
  }

  async findAll(loanApplicationId?: string) {
    const where = loanApplicationId ? { loanApplicationId } : {};
    return this.prisma.loanDisbursement.findMany({
      where,
      include: {
        loanApplication: {
          select: { id: true, applicationNumber: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string) {
    const disbursement = await this.prisma.loanDisbursement.findUnique({
      where: { id },
      include: {
        loanApplication: {
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
      },
    });
    if (!disbursement) throw new NotFoundException('Disbursement not found');
    return disbursement;
  }

  async updateStatus(id: string, status: string, providerReference?: string) {
    const current = await this.findById(id);
    const next = status as DisbursementStatus;
    if (current.status === next) return current;
    if (FINAL_STATUSES.includes(current.status) || (current.status === 'SUCCESS' && !AFTER_SUCCESS.includes(next))) {
      throw new ConflictException(`This payout is already ${current.status.toLowerCase()} and cannot be changed to ${next.toLowerCase()}.`);
    }

    const updateData: Record<string, unknown> = { status };

    if (status === 'SUCCESS') {
      updateData.successAt = new Date();
      updateData.providerReference = providerReference;
    } else if (status === 'FAILED') {
      updateData.failedAt = new Date();
    } else if (status === 'PROCESSING') {
      updateData.attemptedAt = new Date();
    }

    // The status condition stops two admins from recording different outcomes for one payout.
    const written = await this.prisma.loanDisbursement
      .updateMany({ where: { id, status: current.status }, data: updateData as never })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException('This payment reference is already used for another payout.');
        }
        throw error;
      });
    if (written.count !== 1) throw new ConflictException('This payout was just updated. Refresh and try again.');
    const updated = await this.prisma.loanDisbursement.findUniqueOrThrow({ where: { id } });
    if (status === 'SUCCESS') {
      await this.notifications?.publish({
        eventType: 'DISBURSEMENT',
        userId: current.loanApplication.user.id,
        referenceId: id,
        dedupeKey: `disbursement:${id}:success`,
        variables: {
          amount: new Prisma.Decimal(String(updated.amount)).toFixed(2),
          applicationNumber: current.loanApplication.applicationNumber,
        },
      });
      await this.referrals?.checkRefereeProgress(current.loanApplication.user.id);
    }
    return updated;
  }

  async listByStatus(status: string, page = 1, limit = 10) {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.prisma.loanDisbursement.findMany({
        where: { status: status as never },
        include: {
          loanApplication: {
            select: { id: true, applicationNumber: true },
          },
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.loanDisbursement.count({ where: { status: status as never } }),
    ]);

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}
