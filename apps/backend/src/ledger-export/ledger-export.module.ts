import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LedgerExportJob } from './entities/ledger-export-job.entity';
import { SorobanEvent } from '../soroban-events/entities/soroban-event.entity';
import { LedgerExportService } from './ledger-export.service';
import { LedgerExportController } from './ledger-export.controller';

@Module({
  imports: [TypeOrmModule.forFeature([LedgerExportJob, SorobanEvent])],
  controllers: [LedgerExportController],
  providers: [LedgerExportService],
})
export class LedgerExportModule {}
