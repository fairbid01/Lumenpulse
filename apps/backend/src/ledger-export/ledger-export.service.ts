import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  LedgerExportJob,
  LedgerExportFormat,
  LedgerExportStatus,
} from './entities/ledger-export-job.entity';
import { SorobanEvent } from '../soroban-events/entities/soroban-event.entity';

const BATCH_SIZE = 500;

interface RawEventRecord {
  id: string;
  txHash: string;
  eventIndex: number;
  contractId: string | null;
  eventType: string | null;
  ledgerSequence: number | null;
  status: string;
  rawPayload: Record<string, unknown>;
  createdAt: string;
}

interface NormalizedEventRecord {
  id: string;
  txHash: string;
  eventIndex: number;
  contractId: string | null;
  eventType: string | null;
  ledgerSequence: number | null;
  status: string;
  topic: unknown[];
  value: unknown;
  inSuccessfulContractCall: boolean | null;
  ledgerClosedAt: string | null;
  createdAt: string;
}

@Injectable()
export class LedgerExportService {
  private readonly logger = new Logger(LedgerExportService.name);

  constructor(
    @InjectRepository(LedgerExportJob)
    private readonly exportJobRepo: Repository<LedgerExportJob>,
    @InjectRepository(SorobanEvent)
    private readonly eventRepo: Repository<SorobanEvent>,
  ) {}

  async createExportJob(
    startLedger: number,
    endLedger: number,
    format: LedgerExportFormat,
  ): Promise<LedgerExportJob> {
    this.validateRange(startLedger, endLedger);

    const job = this.exportJobRepo.create({ startLedger, endLedger, format });
    const saved = await this.exportJobRepo.save(job);

    this.processJob(saved.id, startLedger, endLedger, format).catch(
      (err: unknown) => {
        this.logger.error(
          `Ledger export job ${saved.id} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      },
    );

    return saved;
  }

  async getJob(id: string): Promise<LedgerExportJob> {
    const job = await this.exportJobRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException(`Ledger export job ${id} not found`);
    return job;
  }

  async listJobs(limit = 20): Promise<LedgerExportJob[]> {
    return this.exportJobRepo.find({
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  private async processJob(
    jobId: string,
    startLedger: number,
    endLedger: number,
    format: LedgerExportFormat,
  ): Promise<void> {
    await this.exportJobRepo.update(jobId, {
      status: LedgerExportStatus.PROCESSING,
    });

    try {
      const events = await this.fetchEventsInRange(startLedger, endLedger);

      const rawData = this.buildRawOutput(events, format);
      const normalizedData = this.buildNormalizedOutput(events, format);

      await this.exportJobRepo.update(jobId, {
        status: LedgerExportStatus.COMPLETED,
        rawData,
        normalizedData,
        eventCount: events.length,
      });

      this.logger.log(
        `Ledger export job ${jobId} completed: ${events.length} events ` +
          `for ledgers ${startLedger}–${endLedger}`,
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      await this.exportJobRepo.update(jobId, {
        status: LedgerExportStatus.FAILED,
        errorMessage: message,
      });
      throw err;
    }
  }

  private async fetchEventsInRange(
    startLedger: number,
    endLedger: number,
  ): Promise<SorobanEvent[]> {
    const allEvents: SorobanEvent[] = [];
    let offset = 0;
    let hasMore = true;

    while (hasMore) {
      const batch = await this.eventRepo
        .createQueryBuilder('event')
        .where('event.ledgerSequence >= :startLedger', { startLedger })
        .andWhere('event.ledgerSequence <= :endLedger', { endLedger })
        .orderBy('event.ledgerSequence', 'ASC')
        .addOrderBy('event.eventIndex', 'ASC')
        .skip(offset)
        .take(BATCH_SIZE)
        .getMany();

      allEvents.push(...batch);
      hasMore = batch.length === BATCH_SIZE;
      offset += BATCH_SIZE;
    }

    return allEvents;
  }

  private buildRawOutput(
    events: SorobanEvent[],
    format: LedgerExportFormat,
  ): string {
    const records: RawEventRecord[] = events.map((e) => ({
      id: e.id,
      txHash: e.txHash,
      eventIndex: e.eventIndex,
      contractId: e.contractId,
      eventType: e.eventType,
      ledgerSequence: e.ledgerSequence,
      status: e.status,
      rawPayload: e.rawPayload,
      createdAt: e.createdAt.toISOString(),
    }));

    if (format === LedgerExportFormat.JSON) {
      return JSON.stringify(records, null, 2);
    }
    return this.buildRawCsv(records);
  }

  private buildNormalizedOutput(
    events: SorobanEvent[],
    format: LedgerExportFormat,
  ): string {
    const records: NormalizedEventRecord[] = events.map((e) => {
      const payload = e.rawPayload ?? {};
      return {
        id: e.id,
        txHash: e.txHash,
        eventIndex: e.eventIndex,
        contractId: e.contractId,
        eventType: e.eventType,
        ledgerSequence: e.ledgerSequence,
        status: e.status,
        topic: (payload.topic as unknown[]) ?? [],
        value: payload.value ?? null,
        inSuccessfulContractCall:
          (payload.inSuccessfulContractCall as boolean) ?? null,
        ledgerClosedAt:
          (payload.ledgerClosedAt as string) ?? null,
        createdAt: e.createdAt.toISOString(),
      };
    });

    if (format === LedgerExportFormat.JSON) {
      return JSON.stringify(records, null, 2);
    }
    return this.buildNormalizedCsv(records);
  }

  private buildRawCsv(records: RawEventRecord[]): string {
    const header =
      'id,tx_hash,event_index,contract_id,event_type,ledger_sequence,status,raw_payload,created_at';
    const rows = records.map((r) =>
      [
        this.escapeCsv(r.id),
        this.escapeCsv(r.txHash),
        r.eventIndex,
        this.escapeCsv(r.contractId ?? ''),
        this.escapeCsv(r.eventType ?? ''),
        r.ledgerSequence ?? '',
        r.status,
        this.escapeCsv(JSON.stringify(r.rawPayload)),
        r.createdAt,
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }

  private buildNormalizedCsv(records: NormalizedEventRecord[]): string {
    const header =
      'id,tx_hash,event_index,contract_id,event_type,ledger_sequence,status,topic,value,in_successful_contract_call,ledger_closed_at,created_at';
    const rows = records.map((r) =>
      [
        this.escapeCsv(r.id),
        this.escapeCsv(r.txHash),
        r.eventIndex,
        this.escapeCsv(r.contractId ?? ''),
        this.escapeCsv(r.eventType ?? ''),
        r.ledgerSequence ?? '',
        r.status,
        this.escapeCsv(JSON.stringify(r.topic)),
        this.escapeCsv(JSON.stringify(r.value)),
        r.inSuccessfulContractCall ?? '',
        this.escapeCsv(r.ledgerClosedAt ?? ''),
        r.createdAt,
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }

  private escapeCsv(value: string): string {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  private validateRange(startLedger: number, endLedger: number): void {
    if (startLedger < 1) {
      throw new Error('startLedger must be >= 1');
    }
    if (endLedger < startLedger) {
      throw new Error('endLedger must be >= startLedger');
    }
  }
}
