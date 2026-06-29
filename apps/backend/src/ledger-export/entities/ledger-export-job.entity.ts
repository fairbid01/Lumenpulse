import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum LedgerExportFormat {
  CSV = 'csv',
  JSON = 'json',
}

export enum LedgerExportStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Entity('ledger_export_jobs')
@Index(['status'])
@Index(['startLedger', 'endLedger'])
export class LedgerExportJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'int' })
  startLedger: number;

  @Column({ type: 'int' })
  endLedger: number;

  @Column({ type: 'enum', enum: LedgerExportFormat, default: LedgerExportFormat.CSV })
  format: LedgerExportFormat;

  @Column({ type: 'enum', enum: LedgerExportStatus, default: LedgerExportStatus.PENDING })
  status: LedgerExportStatus;

  @Column({ type: 'text', nullable: true, default: null })
  rawData: string | null;

  @Column({ type: 'text', nullable: true, default: null })
  normalizedData: string | null;

  @Column({ type: 'int', default: 0 })
  eventCount: number;

  @Column({ type: 'text', nullable: true, default: null })
  errorMessage: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
