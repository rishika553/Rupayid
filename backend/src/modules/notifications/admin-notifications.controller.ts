import { Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentAdmin } from '../admin-auth/current-admin.decorator';
import type { CurrentAdminPayload } from '../admin-auth/current-admin.decorator';
import { NotificationsService } from './notifications.service';

// The global AdminAuthGuard requires a live admin session for /api/admin/*.
@ApiTags('admin-notifications')
@ApiBearerAuth()
@Controller('api/admin/notifications')
export class AdminNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentAdmin() admin: CurrentAdminPayload, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.notifications.findForStaff(admin.userId, Number(page), Number(limit));
  }

  @Post('read-all')
  readAll(@CurrentAdmin() admin: CurrentAdminPayload) {
    return this.notifications.markAllStaffRead(admin.userId);
  }

  @Patch(':id/read')
  read(@Param('id', ParseUUIDPipe) id: string, @CurrentAdmin() admin: CurrentAdminPayload) {
    return this.notifications.markStaffRead(id, admin.userId);
  }
}
