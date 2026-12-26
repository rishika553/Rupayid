import { CreateDisbursementDto, UpdateDisbursementDto } from '../../common/dto/admin-mutations.dto';
import { Controller, Get, Post, Patch, Param, Body, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { DisbursementsService } from './disbursements.service';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { PaginationDto} from '../../common/decorators/api-paginated.decorator';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';

function withoutEncrypted<T extends { beneficiaryAccountEncrypted: string | null }>(row: T) {
  return { ...row, beneficiaryAccountEncrypted: undefined };
}

@ApiTags('disbursements')
@Controller('disbursements')
@ApiBearerAuth()
@Roles('ADMIN', 'UNDERWRITER')
export class DisbursementsController {
  constructor(private readonly disbursementsService: DisbursementsService) {}

  @Post()
  @ApiOperation({ summary: 'Initiate a disbursement' })
  async initiate(
    @Body() data: CreateDisbursementDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    const created = await this.disbursementsService.initiate(data.loanApplicationId, {
      amount: data.amount,
      method: data.method,
      beneficiaryAccount: data.beneficiaryAccount,
      initiatedBy: user.id,
    });
    return withoutEncrypted(created);
  }

  @Get()
  @ApiPaginatedResponse()
  @ApiOperation({ summary: 'List disbursements' })
  async findAll(@Query('loanApplicationId') loanApplicationId?: string) {
    return (await this.disbursementsService.findAll(loanApplicationId)).map(withoutEncrypted);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get disbursement by ID' })
  async findOne(@Param('id') id: string) {
    return withoutEncrypted(await this.disbursementsService.findById(id));
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update disbursement status' })
  async updateStatus(
    @Param('id') id: string,
    @Body() data: UpdateDisbursementDto,
  ) {
    return withoutEncrypted(await this.disbursementsService.updateStatus(id, data.status, data.providerReference));
  }

  @Get('status/:status')
  @ApiPaginatedResponse()
  @ApiOperation({ summary: 'List disbursements by status' })
  async listByStatus(
    @Param('status') status: string,
    @Query() pagination: PaginationDto,
  ) {
    const page = await this.disbursementsService.listByStatus(status, pagination.page, pagination.limit);
    return { ...page, data: page.data.map(withoutEncrypted) };
  }
}
