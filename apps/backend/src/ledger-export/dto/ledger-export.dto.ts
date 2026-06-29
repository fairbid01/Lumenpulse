import {
  IsInt,
  IsEnum,
  Min,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  Validate,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import {
  LedgerExportFormat,
  LedgerExportStatus,
} from '../entities/ledger-export-job.entity';

@ValidatorConstraint({ name: 'LedgerRange', async: false })
export class LedgerRangeConstraint implements ValidatorConstraintInterface {
  validate(endLedger: number, args: { object: { startLedger: number } }): boolean {
    return endLedger >= args.object.startLedger;
  }

  defaultMessage(): string {
    return 'endLedger must be greater than or equal to startLedger';
  }
}

export class CreateLedgerExportDto {
  @ApiProperty({
    description: 'Start ledger sequence number (inclusive)',
    example: 100000,
    minimum: 1,
  })
  @IsInt()
  @Min(1)
  startLedger: number;

  @ApiProperty({
    description: 'End ledger sequence number (inclusive)',
    example: 101000,
    minimum: 1,
  })
  @IsInt()
  @Min(1)
  @Validate(LedgerRangeConstraint)
  endLedger: number;

  @ApiProperty({
    description: 'Export format',
    enum: LedgerExportFormat,
    default: LedgerExportFormat.CSV,
  })
  @IsEnum(LedgerExportFormat)
  format: LedgerExportFormat;
}

export class LedgerExportResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  startLedger: number;

  @ApiProperty()
  endLedger: number;

  @ApiProperty({ enum: LedgerExportFormat })
  format: LedgerExportFormat;

  @ApiProperty({ enum: LedgerExportStatus })
  status: LedgerExportStatus;

  @ApiProperty()
  eventCount: number;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
