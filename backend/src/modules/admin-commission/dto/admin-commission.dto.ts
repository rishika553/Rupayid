import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class ReferralSlabInputDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(0)
  minCount!: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxCount?: number | null;

  @ApiProperty({ example: 1000, description: 'basis points (10% = 1000)' })
  @IsInt()
  @Min(0)
  @Max(10_000)
  percentBps!: number;
}

export class IncomeSlabInputDto {
  @ApiProperty({ example: '0' })
  @IsNumberString()
  minAmount!: string;

  @ApiPropertyOptional({ example: '1000' })
  @IsOptional()
  @IsNumberString()
  maxAmount?: string | null;

  @ApiProperty({ example: 1000 })
  @IsInt()
  @Min(0)
  @Max(10_000)
  percentBps!: number;
}

export class CreatePolicyDraftDto {
  @ApiPropertyOptional({ enum: ['REFERRAL_COUNT', 'INTEREST_INCOME', 'COMBINED'] })
  @IsOptional()
  @IsEnum(['REFERRAL_COUNT', 'INTEREST_INCOME', 'COMBINED'])
  method?: 'REFERRAL_COUNT' | 'INTEREST_INCOME' | 'COMBINED';

  @ApiPropertyOptional({ enum: ['MULTIPLY', 'MAX', 'MIN', 'ADD'] })
  @IsOptional()
  @IsEnum(['MULTIPLY', 'MAX', 'MIN', 'ADD'])
  combineFormula?: 'MULTIPLY' | 'MAX' | 'MIN' | 'ADD';

  @ApiPropertyOptional({ enum: ['LIFETIME', 'MONTHLY', 'ROLLING_90D', 'ROLLING_365D'] })
  @IsOptional()
  @IsEnum(['LIFETIME', 'MONTHLY', 'ROLLING_90D', 'ROLLING_365D'])
  countWindow?: 'LIFETIME' | 'MONTHLY' | 'ROLLING_90D' | 'ROLLING_365D';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  effectiveFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ type: [ReferralSlabInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReferralSlabInputDto)
  referralSlabs?: ReferralSlabInputDto[];

  @ApiPropertyOptional({ type: [IncomeSlabInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IncomeSlabInputDto)
  incomeSlabs?: IncomeSlabInputDto[];
}

export class HoldCommissionDto {
  @ApiProperty()
  @IsString()
  reason!: string;
}

export class ReleaseCommissionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class BuildPayoutBatchDto {
  @ApiProperty({ type: [String], description: 'commission_entry ids (status=APPROVED)' })
  @IsArray()
  @IsUUID('all', { each: true })
  commissionEntryIds!: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class MarkPayoutPaidDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  externalRef?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreditReferralRewardDto {
  @ApiProperty({ description: 'Referral row id to credit.' })
  @IsUUID()
  referralId!: string;

  @ApiProperty({ example: 500, description: 'Reward amount in rupees.' })
  @IsNumberString()
  rewardAmount!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class CommissionLedgerQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  referrerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  refereeId?: string;

  @ApiPropertyOptional({ enum: ['ACCRUED', 'APPROVED', 'ON_HOLD', 'PAID', 'REVERSED', 'FAILED'] })
  @IsOptional()
  @IsEnum(['ACCRUED', 'APPROVED', 'ON_HOLD', 'PAID', 'REVERSED', 'FAILED'])
  status?: 'ACCRUED' | 'APPROVED' | 'ON_HOLD' | 'PAID' | 'REVERSED' | 'FAILED';

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  @Type(() => Number)
  limit?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  offset?: number;
}
