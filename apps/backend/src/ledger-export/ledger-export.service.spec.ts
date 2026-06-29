import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { LedgerExportService } from './ledger-export.service';
import {
  LedgerExportJob,
  LedgerExportFormat,
  LedgerExportStatus,
} from './entities/ledger-export-job.entity';
import { SorobanEvent } from '../soroban-events/entities/soroban-event.entity';

const mockEvent = (
  overrides: Partial<SorobanEvent> = {},
): SorobanEvent =>
  ({
    id: 'evt-1',
    txHash: 'txhash123abc',
    eventIndex: 0,
    contractId: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
    eventType: 'transfer',
    ledgerSequence: 100050,
    status: 'processed',
    rawPayload: {
      id: 'evt-1',
      type: 'contract',
      ledger: 100050,
      ledgerClosedAt: '2024-01-15T10:30:00Z',
      txHash: 'txhash123abc',
      topic: ['dHJhbnNmZXI=', 'eyJhZGRyZXNzIjoiR0FCQyJ9'],
      value: 'eyJhbW91bnQiOiIxMDAwIn0=',
      inSuccessfulContractCall: true,
    },
    createdAt: new Date('2024-01-15T10:30:00Z'),
    ...overrides,
  }) as unknown as SorobanEvent;

describe('LedgerExportService', () => {
  let service: LedgerExportService;

  const mockExportJobRepo = {
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
  };

  const mockEventRepo = {
    find: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LedgerExportService,
        {
          provide: getRepositoryToken(LedgerExportJob),
          useValue: mockExportJobRepo,
        },
        {
          provide: getRepositoryToken(SorobanEvent),
          useValue: mockEventRepo,
        },
      ],
    }).compile();

    service = module.get<LedgerExportService>(LedgerExportService);
  });

  describe('createExportJob', () => {
    it('creates and returns a pending job', async () => {
      const job: Partial<LedgerExportJob> = {
        id: 'job-1',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([]);
      mockExportJobRepo.update.mockResolvedValue(undefined);

      const result = await service.createExportJob(
        100000,
        100100,
        LedgerExportFormat.CSV,
      );

      expect(result.status).toBe(LedgerExportStatus.PENDING);
      expect(result.startLedger).toBe(100000);
      expect(result.endLedger).toBe(100100);
      expect(mockExportJobRepo.save).toHaveBeenCalledWith(job);
    });

    it('rejects invalid ledger range', async () => {
      await expect(
        service.createExportJob(100100, 100000, LedgerExportFormat.CSV),
      ).rejects.toThrow('endLedger must be >= startLedger');
    });
  });

  describe('getJob', () => {
    it('returns the job when found', async () => {
      const job = { id: 'job-1', status: LedgerExportStatus.COMPLETED };
      mockExportJobRepo.findOne.mockResolvedValue(job);

      const result = await service.getJob('job-1');
      expect(result).toBe(job);
    });

    it('throws NotFoundException when job not found', async () => {
      mockExportJobRepo.findOne.mockResolvedValue(null);
      await expect(service.getJob('missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('listJobs', () => {
    it('returns jobs ordered by createdAt DESC', async () => {
      const jobs = [{ id: 'job-2' }, { id: 'job-1' }];
      mockExportJobRepo.find.mockResolvedValue(jobs);

      const result = await service.listJobs();
      expect(result).toHaveLength(2);
      expect(mockExportJobRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ order: { createdAt: 'DESC' }, take: 20 }),
      );
    });
  });

  describe('CSV generation', () => {
    it('builds raw CSV with correct headers', async () => {
      const job: Partial<LedgerExportJob> = {
        id: 'job-1',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([mockEvent()]);

      let capturedRaw = '';
      let capturedNormalized = '';
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          if (data.rawData) capturedRaw = data.rawData;
          if (data.normalizedData) capturedNormalized = data.normalizedData;
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100100, LedgerExportFormat.CSV);
      await new Promise((r) => setTimeout(r, 50));

      expect(capturedRaw).toContain(
        'id,tx_hash,event_index,contract_id,event_type,ledger_sequence,status,raw_payload,created_at',
      );
      expect(capturedRaw).toContain('txhash123abc');
      expect(capturedRaw).toContain('transfer');
      expect(capturedRaw).toContain('100050');
    });

    it('builds normalized CSV with extracted fields', async () => {
      const job: Partial<LedgerExportJob> = {
        id: 'job-2',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([mockEvent()]);

      let capturedNormalized = '';
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          if (data.normalizedData) capturedNormalized = data.normalizedData;
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100100, LedgerExportFormat.CSV);
      await new Promise((r) => setTimeout(r, 50));

      expect(capturedNormalized).toContain(
        'id,tx_hash,event_index,contract_id,event_type,ledger_sequence,status,topic,value,in_successful_contract_call,ledger_closed_at,created_at',
      );
      expect(capturedNormalized).toContain('true');
      expect(capturedNormalized).toContain('2024-01-15T10:30:00Z');
    });

    it('builds JSON output when format is json', async () => {
      const job: Partial<LedgerExportJob> = {
        id: 'job-3',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.JSON,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([mockEvent()]);

      let capturedRaw = '';
      let capturedNormalized = '';
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          if (data.rawData) capturedRaw = data.rawData;
          if (data.normalizedData) capturedNormalized = data.normalizedData;
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100100, LedgerExportFormat.JSON);
      await new Promise((r) => setTimeout(r, 50));

      const parsed = JSON.parse(capturedRaw);
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed[0].txHash).toBe('txhash123abc');
      expect(parsed[0].rawPayload).toBeDefined();

      const normalizedParsed = JSON.parse(capturedNormalized);
      expect(normalizedParsed[0].topic).toEqual([
        'dHJhbnNmZXI=',
        'eyJhZGRyZXNzIjoiR0FCQyJ9',
      ]);
    });

    it('marks job as failed when processing throws', async () => {
      const job: Partial<LedgerExportJob> = {
        id: 'job-4',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockRejectedValue(new Error('DB connection lost'));

      const updates: Array<Partial<LedgerExportJob>> = [];
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          updates.push(data);
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100100, LedgerExportFormat.CSV);
      await new Promise((r) => setTimeout(r, 50));

      const failedUpdate = updates.find(
        (u) => u.status === LedgerExportStatus.FAILED,
      );
      expect(failedUpdate).toBeDefined();
      expect(failedUpdate?.errorMessage).toBe('DB connection lost');
    });
  });

  describe('idempotency', () => {
    it('produces identical output for the same ledger range', async () => {
      const events = [mockEvent()];

      const run = async () => {
        const job: Partial<LedgerExportJob> = {
          id: `job-${Math.random()}`,
          startLedger: 100000,
          endLedger: 100100,
          format: LedgerExportFormat.CSV,
          status: LedgerExportStatus.PENDING,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        mockExportJobRepo.create.mockReturnValue(job);
        mockExportJobRepo.save.mockResolvedValue(job);
        mockEventRepo.find.mockResolvedValue(events);

        let capturedRaw = '';
        let capturedNormalized = '';
        mockExportJobRepo.update.mockImplementation(
          (_id: string, data: Partial<LedgerExportJob>) => {
            if (data.rawData) capturedRaw = data.rawData;
            if (data.normalizedData) capturedNormalized = data.normalizedData;
            return Promise.resolve(undefined);
          },
        );

        await service.createExportJob(
          100000,
          100100,
          LedgerExportFormat.CSV,
        );
        await new Promise((r) => setTimeout(r, 50));
        return { raw: capturedRaw, normalized: capturedNormalized };
      };

      const first = await run();
      const second = await run();

      expect(first.raw).toBe(second.raw);
      expect(first.normalized).toBe(second.normalized);
    });
  });

  describe('edge cases', () => {
    it('handles empty event range', async () => {
      const job: Partial<LedgerExportJob> = {
        id: 'job-empty',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([]);

      let capturedEventCount = 0;
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          if (data.eventCount !== undefined) capturedEventCount = data.eventCount;
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100100, LedgerExportFormat.CSV);
      await new Promise((r) => setTimeout(r, 50));

      expect(capturedEventCount).toBe(0);
    });

    it('handles single ledger', async () => {
      const job: Partial<LedgerExportJob> = {
        id: 'job-single',
        startLedger: 100000,
        endLedger: 100000,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([mockEvent()]);

      let capturedRaw = '';
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          if (data.rawData) capturedRaw = data.rawData;
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100000, LedgerExportFormat.CSV);
      await new Promise((r) => setTimeout(r, 50));

      const lines = capturedRaw.split('\n');
      expect(lines.length).toBe(2); // header + 1 data row
    });

    it('handles events with null fields', async () => {
      const eventWithNulls = mockEvent({
        contractId: null,
        eventType: null,
        ledgerSequence: null,
        rawPayload: {} as Record<string, unknown>,
      });

      const job: Partial<LedgerExportJob> = {
        id: 'job-nulls',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([eventWithNulls]);

      let capturedRaw = '';
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          if (data.rawData) capturedRaw = data.rawData;
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100100, LedgerExportFormat.CSV);
      await new Promise((r) => setTimeout(r, 50));

      expect(capturedRaw).toContain(',,'); // empty fields for null contractId and eventType
    });

    it('escapes CSV values with commas and quotes', async () => {
      const eventWithCommas = mockEvent({
        rawPayload: {
          description: ' transfer, with "quotes" ',
        } as unknown as Record<string, unknown>,
      });

      const job: Partial<LedgerExportJob> = {
        id: 'job-csv-escape',
        startLedger: 100000,
        endLedger: 100100,
        format: LedgerExportFormat.CSV,
        status: LedgerExportStatus.PENDING,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockExportJobRepo.create.mockReturnValue(job);
      mockExportJobRepo.save.mockResolvedValue(job);
      mockEventRepo.find.mockResolvedValue([eventWithCommas]);

      let capturedRaw = '';
      mockExportJobRepo.update.mockImplementation(
        (_id: string, data: Partial<LedgerExportJob>) => {
          if (data.rawData) capturedRaw = data.rawData;
          return Promise.resolve(undefined);
        },
      );

      await service.createExportJob(100000, 100100, LedgerExportFormat.CSV);
      await new Promise((r) => setTimeout(r, 50));

      expect(capturedRaw).toContain('" transfer, with ""quotes"" "');
    });
  });
});
