import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DisbursementMethod, DisbursementStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { BANK_VERIFICATION_METHODS } from '../../disbursements/beneficiary';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class AdminLoanListQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;
}

export class AdminLoanApproveDto {
  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(9999999999.99)
  approvedAmount!: number;

  @ApiProperty({ description: 'Installment count in the chosen frequency (months, weeks or days).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  approvedTenure!: number;

  @ApiProperty({ description: 'Annual interest rate kept for audit; actual EMI uses interestAmount when provided.' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(999.9999)
  approvedInterest!: number;

  @ApiPropertyOptional({
    description:
      'Flat total interest amount the admin is charging for the full tenure. When supplied along with repaymentFrequency and approvedTenure, the backend builds equal-installment snapshot terms.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(99999999.99)
  interestAmount?: number;

  @ApiPropertyOptional({ enum: ['MONTHLY', 'WEEKLY', 'DAILY', 'ONE_TIME'] })
  @IsOptional()
  @IsEnum(['MONTHLY', 'WEEKLY', 'DAILY', 'ONE_TIME'])
  repaymentFrequency?: 'MONTHLY' | 'WEEKLY' | 'DAILY' | 'ONE_TIME';

  @ApiPropertyOptional({ description: 'If true, the loan waits in REVISION_PENDING for the customer to accept the revised terms.' })
  @IsOptional()
  @IsBoolean()
  requiresCustomerAcceptance?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminLoanRejectDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class AdminDisburseDto {
  @ApiProperty()
  @IsUUID()
  loanApplicationId!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount!: number;

  @ApiPropertyOptional({ enum: DisbursementMethod, default: DisbursementMethod.NEFT })
  @IsOptional()
  @IsEnum(DisbursementMethod)
  method?: DisbursementMethod;
}

export class AdminBankVerificationDto {
  @ApiProperty({ enum: BANK_VERIFICATION_METHODS, description: 'How the account was actually checked' })
  @IsIn(BANK_VERIFICATION_METHODS)
  method!: (typeof BANK_VERIFICATION_METHODS)[number];

  @ApiProperty({ description: 'Bank reference (UTR) or a note identifying the document checked' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  reference!: string;
}

export class AdminDisbursementStatusDto {
  @ApiProperty({ enum: DisbursementStatus })
  @IsEnum(DisbursementStatus)
  status!: DisbursementStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  providerReference?: string;
}

export class AdminDisbursementListQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  loanApplicationId?: string;
}
