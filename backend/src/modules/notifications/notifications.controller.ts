import { SendNotificationDto, CreateNotificationTemplateDto } from '../../common/dto/admin-mutations.dto';
import { Controller, Get, HttpCode, Post, Patch, Param, Body, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { RegisterDeviceDto, UnregisterDeviceDto } from './dto/device.dto';
import { PushDevicesService } from './push-devices.service';
import { NotificationsService } from './notifications.service';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';

@ApiTags('notifications')
@Controller('notifications')
@ApiBearerAuth()
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly pushDevices: PushDevicesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get my notifications' })
  async myNotifications(
    @CurrentUser() user: CurrentUserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notificationsService.findByUser(user.id, Number(page), Number(limit));
  }

  @Get('my')
  @ApiOperation({ summary: 'Get my notifications (legacy alias)' })
  async myNotificationsAlias(
    @CurrentUser() user: CurrentUserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notificationsService.findByUser(user.id, Number(page), Number(limit));
  }

  @Get('preferences')
  @ApiOperation({ summary: 'My SMS/email notification preferences (in-app is always on)' })
  async preferences(@CurrentUser() user: CurrentUserPayload) {
    return this.notificationsService.getPreferences(user.id);
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Update my SMS/email notification preferences' })
  async updatePreferences(@CurrentUser() user: CurrentUserPayload, @Body() body: Record<string, unknown>) {
    return this.notificationsService.updatePreferences(user.id, body);
  }

  @Post('devices')
  @HttpCode(200)
  @ApiOperation({ summary: 'Register this phone for push notifications' })
  async registerDevice(@CurrentUser() user: CurrentUserPayload, @Body() dto: RegisterDeviceDto) {
    return this.pushDevices.register(user.id, dto.token, dto.platform);
  }

  @Post('devices/unregister')
  @HttpCode(200)
  @ApiOperation({ summary: 'Stop push notifications on this phone (called at sign-out)' })
  async unregisterDevice(@CurrentUser() user: CurrentUserPayload, @Body() dto: UnregisterDeviceDto) {
    return this.pushDevices.unregister(user.id, dto.token);
  }

  @Post('read-all')
  @ApiOperation({ summary: 'Mark all customer notifications as read' })
  async markAllAsRead(@CurrentUser() user: CurrentUserPayload) {
    return this.notificationsService.markAllAsRead(user.id);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark notification as read' })
  async markAsRead(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload) {
    return this.notificationsService.markAsRead(id, user.id);
  }

  @Post('send')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Send a notification' })
  async send(@Body() data: SendNotificationDto) {
    return this.notificationsService.send(data);
  }

  @Get('templates')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'List notification templates' })
  async getTemplates() {
    return this.notificationsService.getTemplates();
  }

  @Post('templates')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create or update notification template' })
  async createTemplate(@Body() data: CreateNotificationTemplateDto) {
    return this.notificationsService.createTemplate(data);
  }
}
