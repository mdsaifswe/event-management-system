const { formatPublicEvent } = require('../src/utils/eventFormatter');

/**
 * Upgraded production-style baseline query for benchmarking.
 *
 * Mirrors a realistic, reasonably optimized backend implementation:
 * 1. Applies database-level filtering (status = 'APPROVED', location, dateTime range).
 * 2. Applies identical ordering (dateTime ASC, id ASC).
 * 3. Applies database-level pagination using Prisma `skip` and `take`.
 * 4. Executes `findMany` and `count` concurrently with no unnecessary round trips.
 * 5. Retrieves ALL Event model columns (no Prisma `select` projection) and
 *    projects the required API response fields in JavaScript.
 */
async function runBaselineQuery(prisma, filter) {
  const where = {
    status: 'APPROVED',
    ...(filter.location ? { location: filter.location } : {}),
    ...(filter.dateFrom || filter.dateTo
      ? {
          dateTime: {
            ...(filter.dateFrom ? { gte: filter.dateFrom } : {}),
            ...(filter.dateTo ? { lte: filter.dateTo } : {}),
          },
        }
      : {}),
  };

  const skip = (filter.page - 1) * filter.limit;

  const [rawRows, total] = await Promise.all([
    prisma.event.findMany({
      where,
      orderBy: [{ dateTime: 'asc' }, { id: 'asc' }],
      skip,
      take: filter.limit,
    }),
    prisma.event.count({ where }),
  ]);

  const totalPages = Math.ceil(total / filter.limit);

  const responsePayload = {
    success: true,
    data: {
      events: rawRows.map(formatPublicEvent),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages,
        hasNextPage: filter.page < totalPages,
        hasPreviousPage: filter.page > 1,
      },
    },
  };

  return {
    rawRows,
    rowsReturnedByDb: rawRows.length,
    responsePayload,
    sqlDescription:
      'SELECT id, title, description, dateTime, location, capacity, bookedSeats, status, createdBy, createdAt, updatedAt FROM events WHERE status = ? AND location = ? AND dateTime BETWEEN ? AND ? ORDER BY dateTime ASC, id ASC LIMIT ? OFFSET ? (+ COUNT(*))',
  };
}

module.exports = {
  runBaselineQuery,
};
