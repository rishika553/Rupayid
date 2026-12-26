import { Module } from '@nestjs/common';
import { CommissionCustomerController } from './commission-customer.controller';
import { CommissionService } from './commission.service';

@Module({
  controllers: [CommissionCustomerController],
  providers: [CommissionService],
  exports: [CommissionService],
})
export class CommissionModule {}
