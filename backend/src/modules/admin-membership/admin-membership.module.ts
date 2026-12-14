import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { MembershipModule } from '../membership/membership.module';
import { AdminMembershipController } from './admin-membership.controller';

@Module({
  imports: [AuditModule, MembershipModule],
  controllers: [AdminMembershipController],
})
export class AdminMembershipModule {}
