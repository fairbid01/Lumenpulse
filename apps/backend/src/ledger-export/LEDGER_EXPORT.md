# Ledger-Range Export Generator

Export raw and normalized Soroban event data for a specific ledger range to debug incidents.

## Quick Start

```bash
# Create an export job
curl -X POST http://localhost:3000/ledger-exports \
  -H "Content-Type: application/json" \
  -d '{"startLedger": 100000, "endLedger": 100100, "format": "csv"}'

# Check job status
curl http://localhost:3000/ledger-exports/{jobId}

# Download raw data
curl http://localhost:3000/ledger-exports/{jobId}/download/raw

# Download normalized data
curl http://localhost:3000/ledger-exports/{jobId}/download/normalized
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/ledger-exports` | Create export job (returns 202) |
| `GET` | `/ledger-exports` | List recent jobs |
| `GET` | `/ledger-exports/:id` | Get job status |
| `GET` | `/ledger-exports/:id/download/raw` | Download raw payloads |
| `GET` | `/ledger-exports/:id/download/normalized` | Download normalized data |

## Request Schema

### POST /ledger-exports

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `startLedger` | integer | Yes | Start ledger sequence (inclusive, >= 1) |
| `endLedger` | integer | Yes | End ledger sequence (inclusive, >= startLedger) |
| `format` | string | No | `csv` (default) or `json` |

### Response Schema

| Field | Type | Description |
|-------|------|-------------|
| `id` | UUID | Job identifier |
| `startLedger` | integer | Start ledger |
| `endLedger` | integer | End ledger |
| `format` | string | Export format |
| `status` | string | `pending`, `processing`, `completed`, or `failed` |
| `eventCount` | integer | Number of events exported (0 until completed) |
| `createdAt` | ISO 8601 | Job creation time |
| `updatedAt` | ISO 8601 | Last update time |

## Output File Formats

### Raw CSV Format

Each row is the complete Soroban event as stored in the database.

```
id,tx_hash,event_index,contract_id,event_type,ledger_sequence,status,raw_payload,created_at
evt-1,txhash123abc,0,CDLZ...SC,transfer,100050,processed,"{""id"":""evt-1"",...}",2024-01-15T10:30:00.000Z
```

**Columns:**

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Event primary key |
| `tx_hash` | string | Stellar transaction hash |
| `event_index` | integer | Position within transaction |
| `contract_id` | string | Soroban contract address |
| `event_type` | string | Event type from first topic (e.g. `transfer`, `mint`) |
| `ledger_sequence` | integer | Ledger where event was emitted |
| `status` | string | `pending`, `processed`, or `failed` |
| `raw_payload` | JSON | Full raw payload as stored (base64 XDR topics/values) |
| `created_at` | ISO 8601 | When the event was indexed |

### Normalized CSV Format

Fields extracted from the raw payload for easier analysis.

```
id,tx_hash,event_index,contract_id,event_type,ledger_sequence,status,topic,value,in_successful_contract_call,ledger_closed_at,created_at
evt-1,txhash123abc,0,CDLZ...SC,transfer,100050,processed,"[""dHJhbnNmZXI=""]",""eyJhbW91bnQiOiIxMDAwIn0=""",true,2024-01-15T10:30:00.000Z,2024-01-15T10:30:00.000Z
```

**Columns:**

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Event primary key |
| `tx_hash` | string | Stellar transaction hash |
| `event_index` | integer | Position within transaction |
| `contract_id` | string | Soroban contract address |
| `event_type` | string | Human-readable event type |
| `ledger_sequence` | integer | Ledger where event was emitted |
| `status` | string | Processing status |
| `topic` | JSON array | Base64-encoded topic XDR values |
| `value` | string | Base64-encoded event value XDR |
| `in_successful_contract_call` | boolean | Whether event was in a successful call |
| `ledger_closed_at` | ISO 8601 | When the ledger closed |
| `created_at` | ISO 8601 | When the event was indexed |

### JSON Format

Same data as CSV, but as a JSON array of objects. Each object has the same fields as the CSV columns.

```json
[
  {
    "id": "evt-1",
    "txHash": "txhash123abc",
    "eventIndex": 0,
    "contractId": "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    "eventType": "transfer",
    "ledgerSequence": 100050,
    "status": "processed",
    "rawPayload": { ... },
    "createdAt": "2024-01-15T10:30:00.000Z"
  }
]
```

## Raw vs Normalized: What's the Difference?

| Aspect | Raw | Normalized |
|--------|-----|------------|
| Payload | Complete JSONB blob | Extracted fields |
| Topics | Stored as base64 XDR | Same (base64) but in a clean array |
| Values | Stored as base64 XDR | Extracted as a single value field |
| Metadata | Includes ledger, txHash in payload | Only top-level fields |
| Use case | Full audit/debug | Quick analysis, filtering |

**Raw** is best when you need to decode XDR or verify exact on-chain data.

**Normalized** is best when you need to filter by contract, event type, or ledger without parsing nested JSON.

## Incident Debugging Workflow

1. **Identify the ledger range** of the incident from logs or monitoring
2. **Create an export** for that range:
   ```bash
   curl -X POST http://localhost:3000/ledger-exports \
     -H "Content-Type: application/json" \
     -d '{"startLedger": 100000, "endLedger": 100200, "format": "csv"}'
   ```
3. **Poll the job status** until completed
4. **Download both files** (raw + normalized)
5. **Analyze**:
   - Use normalized data to quickly find events by contract/type
   - Use raw data to decode XDR payloads for exact on-chain state
6. **Cross-reference** with transaction hashes on Stellar Expert or Horizon

## Design Decisions

- **Idempotent**: Running the same export twice produces identical results. The export is read-only and does not modify source data.
- **Batch processing**: Large ranges are fetched in batches of 500 events to avoid memory issues.
- **Async processing**: Jobs run asynchronously to avoid HTTP timeouts on large ranges.
- **Dual output**: Both raw and normalized data are stored so you download once and analyze both views.
- **No auth required**: This is a maintainer-only debugging tool (add auth if exposing publicly).

## Performance Considerations

| Range Size | Estimated Time | Memory |
|------------|---------------|--------|
| 100 ledgers | < 1s | ~5 MB |
| 1,000 ledgers | ~2-5s | ~50 MB |
| 10,000 ledgers | ~10-30s | ~500 MB |

- Large ranges are batched to keep memory bounded
- CSV is more memory-efficient than JSON for large exports
- Consider narrowing the range if you only need specific contracts/event types
