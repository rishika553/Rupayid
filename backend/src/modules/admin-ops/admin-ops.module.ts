import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { DisbursementsModule } from '../disbursements/disbursements.module';
import { LoanProductsModule } from '../loan-products/loan-products.module';
import { LoansModule } from '../loans/loans.module';
import { RepaymentsModule } from '../repayments/repayments.module';
import { AdminOpsController } from './admin-ops.controller';
import { AdminOpsService } from './admin-ops.service';
import { AdminLoanProductsController } from './admin-loan-products.controller';

@Module({
  imports: [AuditModule, LoansModule, DisbursementsModule, RepaymentsModule, LoanProductsModule],
  controllers: [AdminOpsController, AdminLoanProductsController],
  providers: [AdminOpsService],
  exports: [AdminOpsService],
})
export class AdminOpsModule {}
