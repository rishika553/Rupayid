import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { CommissionModule } from '../commission/commission.module';
import { AdminCommissionController } from './admin-commission.controller';
import { AdminCommissionService } from './admin-commission.service';

@Module({
  imports: [AuditModule, CommissionModule],
  controllers: [AdminCommissionController],
  providers: [AdminCommissionService],
  exports: [AdminCommissionService],
})
export class AdminCommissionModule {}
