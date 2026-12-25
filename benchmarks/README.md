# Query Optimization Benchmark

This directory compares a realistic, reasonably optimized baseline event-listing implementation against the optimized implementation used in `GET /api/events` on a real MySQL database.

## Files

- `seed.js` — Seeds a reproducible dataset of 12,000 events (`APPROVED` and `PENDING`) spread across 12 locations and 60 days.
- `baseline.js` — Production-style baseline: applies database-level filtering (`status = 'APPROVED'`, `location`, `dateTime` range), identical ordering, database-level `skip`/`take` pagination, and concurrent `COUNT(*)`, while retrieving all `Event` model columns (no Prisma `select`) and projecting required response fields in JavaScript.
- `optimized.js` — Optimized query: applies identical filtering, ordering, `skip`/`take` pagination, and concurrent `COUNT(*)`, **plus** Prisma `select` projection to exclude unused columns (`createdBy`, `createdAt`, `updatedAt`).
- `run-benchmark.js` — Runs warm-up iterations followed by 10 measured runs with alternating execution order against real MySQL, verifies logical response equivalence, records `EXPLAIN FORMAT=TRADITIONAL` plans, and saves results to `results.json`.
- `results.json` — Latest generated benchmark output (created when running `npm run benchmark`).

## How to Run

1. Ensure `.env` points `DATABASE_URL` to a running MySQL database and migrations have been applied:
   ```bash
   npm run prisma:migrate:deploy
   ```
2. Seed the 12,000-event benchmark dataset:
   ```bash
   npm run seed:benchmark
   ```
3. Run the benchmark:
   ```bash
   npm run benchmark
   ```

## Measurement Methodology

All metrics are collected separately against the same MySQL server, dataset, and filter conditions (`status = 'APPROVED'`, `location = 'Bengaluru'`, `dateFrom = 2027-01-15`, `dateTo = 2027-03-15`, `page = 1`, `limit = 20`):

1. **Database result-set data volume (bytes)** — Logical UTF-8 JSON byte length of raw rows returned by MySQL (including all retrieved columns, and including the `COUNT(*)` scalar row for the optimized query).
2. **MySQL session `Bytes_sent` delta (bytes)** — Supplemental wire-level measurement collected via `mysql2/promise` (`SHOW SESSION STATUS LIKE 'Bytes_sent'`).
3. **Rows examined by MySQL** — Estimated from MySQL `EXPLAIN` plans.
4. **Rows returned by MySQL** — Actual row count returned from MySQL (`+1` for the optimized `COUNT(*)` query).
5. **HTTP response payload size (bytes)** — UTF-8 JSON byte length of the final Express response body (verified identical between baseline and optimized).
6. **Query execution time (ms)** — Measured with `perf_hooks.performance.now()`.

Reduction formula:

```text
((Baseline database data retrieved - Optimized database data retrieved) / Baseline database data retrieved) × 100
```

Target: **≥ 25%** reduction in database result-set data volume.

## Why This Comparison Is Fair

Both implementations run against the same MySQL 9.7.4 database, identical 12,000-event dataset, identical filters (`status = 'APPROVED'`, `location = 'Bengaluru'`, `dateFrom = 2027-01-15`, `dateTo = 2027-03-15`), identical sorting (`dateTime ASC, id ASC`), identical pagination (`page = 1`, `limit = 20`), concurrent `COUNT(*)`, and identical HTTP response payload (`logicalResponseEquivalent: true`). Execution order alternates on every measured run (baseline → optimized on even runs, optimized → baseline on odd runs) to reduce ordering bias.

The **only** difference is column projection: the baseline fetches all `Event` columns (`createdBy`, `createdAt`, `updatedAt` included), while the optimized implementation selects only the columns needed for the API response.

## Verified Results (MySQL 9.7.4, 12,000 events)

Measured across 10 alternating runs after 3 warm-up runs (`benchmarks/results.json`).

| Metric | Production-Style Baseline | Optimized | Change |
|---|---:|---:|---:|
| Database result-set data volume (bytes) | 14,280 | 12,440 | **−12.89%** |
| MySQL `Bytes_sent` delta (bytes) | 13,001.2 | 11,764.2 | **−9.51%** |
| Rows examined (`EXPLAIN` estimate) | 1,500 (750 + 750) | 1,500 (750 + 750) | Identical |
| Rows returned by MySQL | 21 (20 + `COUNT(*)`) | 21 (20 + `COUNT(*)`) | Identical |
| HTTP response payload (bytes) | 12,978 | 12,978 | Identical |
| Average query execution time (ms) | 3.569 | 2.535 | −28.97% |

### Honest Evaluation Against the 25–35% Target

- **Previous unoptimized baseline** (no DB pagination, no `select`): `533,723 bytes → 12,440 bytes` (**−97.67%**, `20.211 ms → 2.181 ms`).
- **Upgraded production-style baseline** (with DB pagination, `COUNT(*)`, and identical index usage, differing only in `select` projection): `14,280 bytes → 12,440 bytes` (**−12.89%**, `3.569 ms → 2.535 ms`).
- **Target range (~25–35%):** **Not reached** with the upgraded baseline. Because `formatPublicEvent` returns the long `description` (`TEXT`, ~450 bytes/row) in both queries, the 3 omitted metadata columns (`createdBy`, `createdAt`, `updatedAt`) represent only **1,840 bytes** across 20 rows (**12.89%** of the result set). In a fair apples-to-apples comparison where both queries already paginate and use `idx_events_status_location_datetime`, column projection alone legitimately saves 12.89% (and 9.51% on raw MySQL `Bytes_sent`).
