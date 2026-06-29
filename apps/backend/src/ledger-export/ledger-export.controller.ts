import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Res,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Query,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { LedgerExportService } from './ledger-export.service';
import {
  CreateLedgerExportDto,
  LedgerExportResponseDto,
} from './dto/ledger-export.dto';
import { LedgerExportStatus } from './entities/ledger-export-job.entity';

@ApiTags('ledger-exports')
@Controller('ledger-exports')
export class LedgerExportController {
  constructor(private readonly ledgerExportService: LedgerExportService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Create an async ledger-range export job' })
  @ApiResponse({ status: 202, type: LedgerExportResponseDto })
  async createJob(
    @Body() dto: CreateLedgerExportDto,
  ): Promise<LedgerExportResponseDto> {
    const job = await this.ledgerExportService.createExportJob(
      dto.startLedger,
      dto.endLedger,
      dto.format,
    );
    return this.toResponseDto(job);
  }

  @Get()
  @ApiOperation({ summary: 'List recent ledger export jobs' })
  @ApiResponse({ status: 200, type: [LedgerExportResponseDto] })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async listJobs(
    @Query('limit') limit?: number,
  ): Promise<LedgerExportResponseDto[]> {
    const jobs = await this.ledgerExportService.listJobs(limit);
    return jobs.map(this.toResponseDto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get ledger export job status' })
  @ApiResponse({ status: 200, type: LedgerExportResponseDto })
  async getJob(@Param('id') id: string): Promise<LedgerExportResponseDto> {
    const job = await this.ledgerExportService.getJob(id);
    return this.toResponseDto(job);
  }

  @Get(':id/download/raw')
  @ApiOperation({ summary: 'Download raw payload data for a completed export' })
  @ApiResponse({ status: 200, description: 'Raw data file download' })
  async downloadRaw(
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const job = await this.ledgerExportService.getJob(id);

    if (job.status !== LedgerExportStatus.COMPLETED || !job.rawData) {
      throw new NotFoundException(
        `Export job ${id} raw data is not ready (status: ${job.status})`,
      );
    }

    const ext = job.format === 'json' ? 'json' : 'csv';
    const filename = `ledger_raw_${job.startLedger}_${job.endLedger}.${ext}`;
    const contentType = job.format === 'json' ? 'application/json' : 'text/csv';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(job.rawData);
  }

  @Get(':id/download/normalized')
  @ApiOperation({
    summary: 'Download normalized data for a completed export',
  })
  @ApiResponse({ status: 200, description: 'Normalized data file download' })
  async downloadNormalized(
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const job = await this.ledgerExportService.getJob(id);

    if (job.status !== LedgerExportStatus.COMPLETED || !job.normalizedData) {
      throw new NotFoundException(
        `Export job ${id} normalized data is not ready (status: ${job.status})`,
      );
    }

    const ext = job.format === 'json' ? 'json' : 'csv';
    const filename = `ledger_normalized_${job.startLedger}_${job.endLedger}.${ext}`;
    const contentType = job.format === 'json' ? 'application/json' : 'text/csv';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(job.normalizedData);
  }

  private toResponseDto(job: {
    id: string;
    startLedger: number;
    endLedger: number;
    format: string;
    status: string;
    eventCount: number;
    createdAt: Date;
    updatedAt: Date;
  }): LedgerExportResponseDto {
    return {
      id: job.id,
      startLedger: job.startLedger,
      endLedger: job.endLedger,
      format: job.format as LedgerExportResponseDto['format'],
      status: job.status as LedgerExportResponseDto['status'],
      eventCount: job.eventCount,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
  }
}
