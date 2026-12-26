import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CreateLoanProductDto, UpdateLoanProductDto } from '../../common/dto/admin-mutations.dto';
import { LoanProductsService } from '../loan-products/loan-products.service';
import { CurrentAdmin } from '../admin-auth/current-admin.decorator';
import type { CurrentAdminPayload } from '../admin-auth/current-admin.decorator';

@ApiTags('admin-loan-products')
@ApiBearerAuth()
@Controller('api/admin/loan-products')
export class AdminLoanProductsController {
  constructor(private readonly loanProducts: LoanProductsService) {}

  @Get()
  @ApiOperation({ summary: 'List all loan products (admin, includes inactive).' })
  async findAll() {
    return this.loanProducts.findAllIncludingInactive();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single loan product by id (admin).' })
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.loanProducts.findById(id);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a loan product (admin).' })
  async create(@Body() data: CreateLoanProductDto) {
    return this.loanProducts.create(data);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a loan product (admin).' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateLoanProductDto,
    @CurrentAdmin() admin: CurrentAdminPayload,
  ) {
    return this.loanProducts.update(id, data, admin.userId);
  }
}
