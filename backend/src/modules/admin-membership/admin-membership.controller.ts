import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { MembershipEnrollmentStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { CurrentAdminPayload } from '../admin-auth/current-admin.decorator';
import { CurrentAdmin } from '../admin-auth/current-admin.decorator';
import { MembershipService } from '../membership/membership.service';
import { PrismaService } from '../prisma/prisma.service';

class RejectDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

@ApiTags('admin-membership')
@ApiBearerAuth()
@Controller('api/admin/membership')
export class AdminMembershipController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly membership: MembershipService,
  ) {}

  @Get('phase')
  @ApiOperation({ summary: 'Current membership phase (PHASE_1 or PHASE_2)' })
  async phase() {
    const current = await this.prisma.membershipPhaseRow.findFirst({
      where: { deactivatedAt: null },
      orderBy: { activatedAt: 'desc' },
    });
    const enrolled = await this.prisma.membershipEnrollment.count({
      where: { verificationStatus: MembershipEnrollmentStatus.APPROVED, phase: 'PHASE_1' },
    });
    return { current, phase1ApprovedCount: enrolled };
  }

  @Get('enrollments')
  listEnrollments(@Query('status') status?: MembershipEnrollmentStatus) {
    return this.prisma.membershipEnrollment.findMany({
      where: status ? { verificationStatus: status } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        payment: { select: { id: true, amount: true, status: true } },
      },
    });
  }

  @Post('enrollments/:id/approve')
  @HttpCode(200)
  async approve(@Param('id', ParseUUIDPipe) id: string, @CurrentAdmin() admin: CurrentAdminPayload) {
    return this.prisma.$transaction(async (tx) => {
      const enrollment = await tx.membershipEnrollment.findUnique({ where: { id } });
      if (!enrollment) throw new NotFoundException('Enrollment not found');
      if (enrollment.verificationStatus === 'APPROVED') {
        throw new BadRequestException('Already approved');
      }
      // Assign Phase 1 sequence atomically if applicable
      let phase1Sequence = enrollment.phase1Sequence;
      if (enrollment.phase === 'PHASE_1' && phase1Sequence === null) {
        const last = await tx.membershipEnrollment.aggregate({
          where: { phase: 'PHASE_1', phase1Sequence: { not: null } },
          _max: { phase1Sequence: true },
        });
        phase1Sequence = (last._max.phase1Sequence ?? 0) + 1;
      }
      const updated = await tx.membershipEnrollment.update({
        where: { id },
        data: {
          verificationStatus: 'APPROVED',
          approvedById: admin.userId,
          approvedAt: new Date(),
          phase1Sequence,
        },
      });
      const rewardId = await this.membership.onMembershipApproved(tx, id);
      const transitioned = await this.membership.maybeTransitionPhase(tx);
      await this.audit.log({
        isActorAdmin: true,
        actionType: 'MEMBERSHIP_ENROLLMENT_APPROVED',
        entityType: 'MembershipEnrollment',
        entityId: id,
        eventCategory: 'membership',
        changedById: admin.userId,
        metadata: { rewardId, transitionedToPhase2: transitioned },
      });
      if (rewardId) {
        await this.audit.log({
          isActorAdmin: true,
          actionType: 'MEMBERSHIP_REWARD_GENERATED',
          entityType: 'MembershipReward',
          entityId: rewardId,
          eventCategory: 'membership',
          changedById: admin.userId,
        });
      }
      if (transitioned) {
        await this.audit.log({
          isActorAdmin: true,
          actionType: 'MEMBERSHIP_PHASE_TRANSITION',
          entityType: 'MembershipPhaseRow',
          entityId: id,
          eventCategory: 'membership',
          changedById: admin.userId,
          message: 'PHASE_1 → PHASE_2',
        });
      }
      return { enrollment: updated, rewardId, transitionedToPhase2: transitioned };
    });
  }

  @Post('rewards/:id/approve')
  @HttpCode(200)
  async approveReward(@Param('id', ParseUUIDPipe) id: string, @CurrentAdmin() admin: CurrentAdminPayload) {
    const reward = await this.prisma.membershipReward.update({
      where: { id },
      data: { status: 'APPROVED', approvedById: admin.userId, approvedAt: new Date() },
    });
    await this.audit.log({
      isActorAdmin: true,
      actionType: 'COMMISSION_APPROVED',
      entityType: 'MembershipReward',
      entityId: id,
      eventCategory: 'membership',
      changedById: admin.userId,
    });
    return reward;
  }

  @Post('rewards/:id/mark-paid')
  @HttpCode(200)
  async markRewardPaid(@Param('id', ParseUUIDPipe) id: string, @CurrentAdmin() admin: CurrentAdminPayload) {
    const reward = await this.prisma.membershipReward.update({
      where: { id },
      data: { status: 'PAID', paidAt: new Date() },
    });
    await this.audit.log({
      isActorAdmin: true,
      actionType: 'MEMBERSHIP_REWARD_PAID',
      entityType: 'MembershipReward',
      entityId: id,
      eventCategory: 'membership',
      changedById: admin.userId,
    });
    return reward;
  }

  @Post('enrollments/:id/reject')
  @HttpCode(200)
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDto,
    @CurrentAdmin() admin: CurrentAdminPayload,
  ) {
    const updated = await this.prisma.membershipEnrollment.update({
      where: { id },
      data: {
        verificationStatus: 'REJECTED',
        approvedById: admin.userId,
        approvedAt: new Date(),
        rejectedReason: dto.reason,
      },
    });
    await this.audit.log({
      isActorAdmin: true,
      actionType: 'MEMBERSHIP_ENROLLMENT_REJECTED',
      entityType: 'MembershipEnrollment',
      entityId: id,
      eventCategory: 'membership',
      changedById: admin.userId,
      message: dto.reason,
    });
    return updated;
  }

  @Get('rewards')
  listRewards(@Query('status') status?: string) {
    return this.prisma.membershipReward.findMany({
      where: status ? { status: status as never } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        referrer: { select: { id: true, firstName: true, lastName: true, email: true } },
        referee: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }
}
