require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const mysql = require('mysql2/promise');
const { PrismaClient } = require('@prisma/client');
const { runBaselineQuery } = require('./baseline');
const { runOptimizedQuery } = require('./optimized');

const prisma = new PrismaClient();

const WARMUP_RUNS = 3;
const MEASURED_RUNS = 10;

// Identical filter conditions used for both baseline and optimized queries.
// Matches a realistic combined status + location + date-range search.
const FILTER = {
  location: 'Bengaluru',
  dateFrom: new Date('2027-01-15T00:00:00.000Z'),
  dateTo: new Date('2027-03-15T23:59:59.999Z'),
  page: 1,
  limit: 20,
};

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Logical serialized result-set byte count for rows retrieved from MySQL.
 * Uses the exact same UTF-8 serialization method for both baseline and optimized.
 */
function measureResultSetBytes(rows, extraScalarRow = null) {
  let total = Buffer.byteLength(JSON.stringify(rows), 'utf8');
  if (extraScalarRow !== null) {
    total += Buffer.byteLength(JSON.stringify([extraScalarRow]), 'utf8');
  }
  return total;
}

async function getMySqlBytesSent(conn) {
  try {
    const [rows] = await conn.query("SHOW SESSION STATUS LIKE 'Bytes_sent'");
    if (rows && rows.length > 0) {
      return Number(rows[0].Value);
    }
  } catch (_err) {
    // Ignore if unavailable
  }
  return null;
}

async function inspectQueryPlan(conn) {
  const baselineExplainSql = `
    EXPLAIN FORMAT=TRADITIONAL
    SELECT id, title, description, dateTime, location, capacity, bookedSeats, status, createdBy, createdAt, updatedAt
    FROM events
    WHERE status = 'APPROVED'
      AND location = ?
      AND dateTime BETWEEN ? AND ?
    ORDER BY dateTime ASC, id ASC
    LIMIT ? OFFSET ?
  `;

  const optimizedExplainSql = `
    EXPLAIN FORMAT=TRADITIONAL
    SELECT id, title, description, dateTime, location, capacity, bookedSeats, status
    FROM events
    WHERE status = 'APPROVED'
      AND location = ?
      AND dateTime BETWEEN ? AND ?
    ORDER BY dateTime ASC, id ASC
    LIMIT ? OFFSET ?
  `;

  const countExplainSql = `
    EXPLAIN FORMAT=TRADITIONAL
    SELECT COUNT(*) AS total
    FROM events
    WHERE status = 'APPROVED'
      AND location = ?
      AND dateTime BETWEEN ? AND ?
  `;

  const paginatedParams = [
    FILTER.location,
    FILTER.dateFrom,
    FILTER.dateTo,
    FILTER.limit,
    (FILTER.page - 1) * FILTER.limit,
  ];
  const filterParams = [FILTER.location, FILTER.dateFrom, FILTER.dateTo];

  const [baselinePlan] = await conn.query(baselineExplainSql, paginatedParams);
  const [optimizedPlan] = await conn.query(optimizedExplainSql, paginatedParams);
  const [countPlan] = await conn.query(countExplainSql, filterParams);

  return {
    baseline: baselinePlan,
    baselineCount: countPlan,
    optimized: optimizedPlan,
    optimizedCount: countPlan,
  };
}

async function measureMySqlRawBytesSent(conn, sql, params) {
  const before = await getMySqlBytesSent(conn);
  const [rows] = await conn.query(sql, params);
  const after = await getMySqlBytesSent(conn);

  return {
    rowCount: rows.length,
    bytesSentDelta: before !== null && after !== null ? Math.max(0, after - before) : null,
  };
}

async function runBenchmark() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be set in .env before running benchmarks.');
  }

  const totalEvents = await prisma.event.count();
  if (totalEvents < 10000) {
    console.warn(
      `Warning: database currently has ${totalEvents} events (< 10,000 recommended). Run "npm run seed:benchmark" first for a representative benchmark.`
    );
  }

  const dbUrl = new URL(process.env.DATABASE_URL);
  const conn = await mysql.createConnection({
    host: dbUrl.hostname,
    port: Number(dbUrl.port || 3306),
    user: decodeURIComponent(dbUrl.username),
    password: decodeURIComponent(dbUrl.password),
    database: dbUrl.pathname.slice(1),
    allowPublicKeyRetrieval: true,
  });
  const [versionRows] = await conn.query('SELECT VERSION() AS version');
  const mysqlVersion = versionRows[0]?.version || 'unknown';

  const explainPlans = await inspectQueryPlan(conn);
  const baselineRowsExamined =
    Number(explainPlans.baseline[0]?.rows || 0) +
    Number(explainPlans.baselineCount[0]?.rows || 0);
  const optimizedRowsExamined =
    Number(explainPlans.optimized[0]?.rows || 0) +
    Number(explainPlans.optimizedCount[0]?.rows || 0);

  // Warm-up runs (not included in measurements)
  for (let i = 0; i < WARMUP_RUNS; i += 1) {
    await runBaselineQuery(prisma, FILTER);
    await runOptimizedQuery(prisma, FILTER);
  }

  const baselineMetrics = {
    resultSetBytes: [],
    mysqlNetworkBytesSent: [],
    rowsReturned: [],
    httpResponseBytes: [],
    executionTimeMs: [],
  };

  const optimizedMetrics = {
    resultSetBytes: [],
    mysqlNetworkBytesSent: [],
    rowsReturned: [],
    httpResponseBytes: [],
    executionTimeMs: [],
  };

  const baselineRawSql = `
    SELECT id, title, description, dateTime, location, capacity, bookedSeats, status, createdBy, createdAt, updatedAt
    FROM events
    WHERE status = 'APPROVED'
      AND location = ?
      AND dateTime BETWEEN ? AND ?
    ORDER BY dateTime ASC, id ASC
    LIMIT ? OFFSET ?
  `;
  const optimizedRawSql = `
    SELECT id, title, description, dateTime, location, capacity, bookedSeats, status
    FROM events
    WHERE status = 'APPROVED'
      AND location = ?
      AND dateTime BETWEEN ? AND ?
    ORDER BY dateTime ASC, id ASC
    LIMIT ? OFFSET ?
  `;
  const countRawSql = `
    SELECT COUNT(*) AS total
    FROM events
    WHERE status = 'APPROVED'
      AND location = ?
      AND dateTime BETWEEN ? AND ?
  `;

  const filterParams = [FILTER.location, FILTER.dateFrom, FILTER.dateTo];
  const paginatedParams = [...filterParams, FILTER.limit, (FILTER.page - 1) * FILTER.limit];

  let lastBaselinePayload = null;
  let lastOptimizedPayload = null;

  const executeBaseline = async () => {
    const start = performance.now();
    const result = await runBaselineQuery(prisma, FILTER);
    const end = performance.now();

    const totalCount = result.responsePayload.data.pagination.total;
    baselineMetrics.executionTimeMs.push(end - start);
    baselineMetrics.rowsReturned.push(result.rowsReturnedByDb + 1); // +1 for COUNT(*) row
    baselineMetrics.resultSetBytes.push(
      measureResultSetBytes(result.rawRows, { total: totalCount })
    );
    baselineMetrics.httpResponseBytes.push(
      Buffer.byteLength(JSON.stringify(result.responsePayload), 'utf8')
    );

    const wireData = await measureMySqlRawBytesSent(conn, baselineRawSql, paginatedParams);
    const wireCount = await measureMySqlRawBytesSent(conn, countRawSql, filterParams);
    if (wireData.bytesSentDelta !== null && wireCount.bytesSentDelta !== null) {
      baselineMetrics.mysqlNetworkBytesSent.push(
        wireData.bytesSentDelta + wireCount.bytesSentDelta
      );
    }
    lastBaselinePayload = result.responsePayload;
  };

  const executeOptimized = async () => {
    const start = performance.now();
    const result = await runOptimizedQuery(prisma, FILTER);
    const end = performance.now();

    const totalCount = result.responsePayload.data.pagination.total;
    optimizedMetrics.executionTimeMs.push(end - start);
    optimizedMetrics.rowsReturned.push(result.rowsReturnedByDb + 1); // +1 for COUNT(*) row
    optimizedMetrics.resultSetBytes.push(
      measureResultSetBytes(result.rawRows, { total: totalCount })
    );
    optimizedMetrics.httpResponseBytes.push(
      Buffer.byteLength(JSON.stringify(result.responsePayload), 'utf8')
    );

    const wireData = await measureMySqlRawBytesSent(conn, optimizedRawSql, paginatedParams);
    const wireCount = await measureMySqlRawBytesSent(conn, countRawSql, filterParams);
    if (wireData.bytesSentDelta !== null && wireCount.bytesSentDelta !== null) {
      optimizedMetrics.mysqlNetworkBytesSent.push(
        wireData.bytesSentDelta + wireCount.bytesSentDelta
      );
    }
    lastOptimizedPayload = result.responsePayload;
  };

  // Alternate execution order across runs to reduce measurement-order bias.
  for (let i = 0; i < MEASURED_RUNS; i += 1) {
    if (i % 2 === 0) {
      await executeBaseline();
      await executeOptimized();
    } else {
      await executeOptimized();
      await executeBaseline();
    }
  }

  // Verify logical response equivalence between baseline and optimized.
  const payloadsMatch =
    JSON.stringify(lastBaselinePayload) === JSON.stringify(lastOptimizedPayload);

  const avgBaselineBytes = average(baselineMetrics.resultSetBytes);
  const avgOptimizedBytes = average(optimizedMetrics.resultSetBytes);
  const dataReductionPercent =
    avgBaselineBytes > 0 ? ((avgBaselineBytes - avgOptimizedBytes) / avgBaselineBytes) * 100 : 0;

  const avgBaselineWire = average(baselineMetrics.mysqlNetworkBytesSent);
  const avgOptimizedWire = average(optimizedMetrics.mysqlNetworkBytesSent);
  const wireReductionPercent =
    avgBaselineWire > 0 ? ((avgBaselineWire - avgOptimizedWire) / avgBaselineWire) * 100 : null;

  const results = {
    generatedAt: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      mysqlVersion,
      totalEventsInDatabase: totalEvents,
      warmupRuns: WARMUP_RUNS,
      measuredRuns: MEASURED_RUNS,
      executionOrder: 'alternating (baseline->optimized on even runs, optimized->baseline on odd runs)',
    },
    filterConditions: {
      status: 'APPROVED',
      location: FILTER.location,
      dateFrom: FILTER.dateFrom.toISOString(),
      dateTo: FILTER.dateTo.toISOString(),
      page: FILTER.page,
      limit: FILTER.limit,
    },
    logicalResponseEquivalent: payloadsMatch,
    methodology: {
      comparison: 'Production-style baseline (database filtering + skip/take pagination + COUNT(*), retrieving all Event columns) vs optimized (identical filtering, pagination, ordering, and COUNT(*), with Prisma select projection for response-required columns only).',
      primaryMetric: 'Logical serialized result-set bytes retrieved from MySQL (UTF-8 JSON over all raw database rows and columns, including COUNT(*) scalar row for both queries).',
      supplementalMetric: 'MySQL session Bytes_sent delta measured via mysql2/promise for equivalent SQL statements (data query + COUNT(*)).',
      rowsExaminedSource: 'MySQL EXPLAIN FORMAT=TRADITIONAL estimate.',
      httpPayloadSource: 'UTF-8 JSON byte length of final Express response payload.',
      formula: '((Baseline database data retrieved - Optimized database data retrieved) / Baseline database data retrieved) * 100',
    },
    baseline: {
      avgResultSetBytes: round(avgBaselineBytes),
      avgMysqlNetworkBytesSent: avgBaselineWire ? round(avgBaselineWire) : null,
      avgRowsExamined: baselineRowsExamined,
      avgRowsReturned: round(average(baselineMetrics.rowsReturned)),
      avgHttpResponseBytes: round(average(baselineMetrics.httpResponseBytes)),
      avgExecutionTimeMs: round(average(baselineMetrics.executionTimeMs), 3),
      explainPlan: explainPlans.baseline,
      countExplainPlan: explainPlans.baselineCount,
    },
    optimized: {
      avgResultSetBytes: round(avgOptimizedBytes),
      avgMysqlNetworkBytesSent: avgOptimizedWire ? round(avgOptimizedWire) : null,
      avgRowsExamined: optimizedRowsExamined,
      avgRowsReturned: round(average(optimizedMetrics.rowsReturned)),
      avgHttpResponseBytes: round(average(optimizedMetrics.httpResponseBytes)),
      avgExecutionTimeMs: round(average(optimizedMetrics.executionTimeMs), 3),
      explainPlan: explainPlans.optimized,
      countExplainPlan: explainPlans.optimizedCount,
    },
    comparison: {
      databaseDataReductionPercent: round(dataReductionPercent),
      mysqlNetworkBytesReductionPercent:
        wireReductionPercent !== null ? round(wireReductionPercent) : null,
      targetPercentRange: '25-35%',
      targetAchieved: dataReductionPercent >= 25 && dataReductionPercent <= 35,
      exceedsMinimumTarget: dataReductionPercent >= 25,
    },
  };

  const outputPath = path.join(__dirname, 'results.json');
  fs.writeFileSync(outputPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');

  console.log('\n=== Event Management System — MySQL Query Benchmark ===');
  console.log(`MySQL Version:               ${mysqlVersion}`);
  console.log(`Total events in DB:          ${totalEvents}`);
  console.log(`Logical response equivalent: ${payloadsMatch}`);
  console.log(`Baseline result-set bytes:   ${results.baseline.avgResultSetBytes} bytes`);
  console.log(`Optimized result-set bytes:  ${results.optimized.avgResultSetBytes} bytes`);
  if (results.comparison.mysqlNetworkBytesReductionPercent !== null) {
    console.log(
      `MySQL Bytes_sent reduction:  ${results.comparison.mysqlNetworkBytesReductionPercent}% (${results.baseline.avgMysqlNetworkBytesSent} -> ${results.optimized.avgMysqlNetworkBytesSent} bytes)`
    );
  }
  console.log(`Baseline rows returned:      ${results.baseline.avgRowsReturned}`);
  console.log(`Optimized rows returned:     ${results.optimized.avgRowsReturned}`);
  console.log(`Baseline execution time:     ${results.baseline.avgExecutionTimeMs} ms`);
  console.log(`Optimized execution time:    ${results.optimized.avgExecutionTimeMs} ms`);
  console.log(`HTTP response payload:       ${results.optimized.avgHttpResponseBytes} bytes`);
  console.log(
    `Data retrieval reduction:    ${results.comparison.databaseDataReductionPercent}% (Target: ~25-35%)`
  );
  console.log(`Target range achieved:       ${results.comparison.targetAchieved ? 'YES' : 'NO'}`);
  console.log(`Saved report to:             ${outputPath}\n`);

  await conn.end();
}

runBenchmark()
  .catch((error) => {
    console.error('Benchmark failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
