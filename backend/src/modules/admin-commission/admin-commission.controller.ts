import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CurrentAdminPayload } from '../admin-auth/current-admin.decorator';
import { CurrentAdmin } from '../admin-auth/current-admin.decorator';
import { AdminCommissionService } from './admin-commission.service';
import {
  BuildPayoutBatchDto,
  CommissionLedgerQueryDto,
  CreatePolicyDraftDto,
  CreditReferralRewardDto,
  HoldCommissionDto,
  MarkPayoutPaidDto,
  ReleaseCommissionDto,
} from './dto/admin-commission.dto';

@ApiTags('admin-commission')
@ApiBearerAuth()
@Controller('api/admin/commissions')
export class AdminCommissionController {
  constructor(private readonly svc: AdminCommissionService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Headline metrics for the commission dashboard' })
  dashboard() {
    return this.svc.dashboard();
  }

  // Policy CRUD
  @Get('config')
  listPolicies() {
    return this.svc.listPolicies();
  }

  @Get('config/:id')
  getPolicy(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getPolicy(id);
  }

  @Post('config/draft')
  createDraft(@Body() dto: CreatePolicyDraftDto, @CurrentAdmin() admin: CurrentAdminPayload) {
    return this.svc.createDraft(admin.userId, dto);
  }

  @Post('config/:id/publish')
  @HttpCode(200)
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentAdmin() admin: CurrentAdminPayload) {
    return this.svc.publish(admin.userId, id);
  }

  // Ledger + approvals
  @Get('ledger')
  listLedger(@Query() query: CommissionLedgerQueryDto) {
    return this.svc.listLedger(query);
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentAdmin() admin: CurrentAdminPayload) {
    return this.svc.approve(admin.userId, id);
  }

  @Post(':id/hold')
  @HttpCode(200)
  hold(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HoldCommissionDto,
    @CurrentAdmin() admin: CurrentAdminPayload,
  ) {
    return this.svc.hold(admin.userId, id, dto);
  }

  @Post(':id/release')
  @HttpCode(200)
  release(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReleaseCommissionDto,
    @CurrentAdmin() admin: CurrentAdminPayload,
  ) {
    return this.svc.release(admin.userId, id, dto);
  }

  // Payouts
  @Post('payouts')
  @HttpCode(201)
  buildPayout(@Body() dto: BuildPayoutBatchDto, @CurrentAdmin() admin: CurrentAdminPayload) {
    return this.svc.buildPayout(admin.userId, dto);
  }

  @Get('payouts')
  listPayouts() {
    return this.svc.listPayouts();
  }

  @Post('payouts/:id/mark-paid')
  @HttpCode(200)
  markPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPayoutPaidDto,
    @CurrentAdmin() admin: CurrentAdminPayload,
  ) {
    return this.svc.markPayoutPaid(admin.userId, id, dto);
  }

  // Reports
  @Get('reports')
  report(@Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.report(from, to);
  }

  // Referral reward credit (admin manual)
  @Get('credit/pending')
  @ApiOperation({ summary: 'List referrals that are eligible for a reward but have not yet been credited.' })
  pendingCredits(@Query('limit') limit?: string) {
    return this.svc.listPendingReferralCredits(limit ? Number(limit) : undefined);
  }

  @Get('credit/preview/:referralId')
  @ApiOperation({
    summary: 'Preview whether a referral is eligible to be credited (KYC + first disbursement + first EMI paid).',
  })
  previewCredit(@Param('referralId', ParseUUIDPipe) referralId: string) {
    return this.svc.previewReferralCredit(referralId);
  }

  @Post('credit')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Manually credit a referral reward. Rejected if the referee has not completed KYC, disbursement and first EMI.',
  })
  creditReward(@Body() dto: CreditReferralRewardDto, @CurrentAdmin() admin: CurrentAdminPayload) {
    return this.svc.creditReferralReward(admin.userId, dto);
  }
}
