const { PUBLIC_EVENT_SELECT, buildApprovedEventWhere } = require('../src/services/eventService');
const { formatPublicEvent } = require('../src/utils/eventFormatter');

/**
 * Optimized event-listing query for benchmarking.
 *
 * Optimizations applied:
 * 1. Explicit Prisma `select` projection (excludes createdBy, createdAt, updatedAt).
 * 2. Database-level filtering on indexed columns (idx_events_status_location_datetime).
 * 3. Database-level pagination using `skip` and `take`.
 * 4. Count query executed concurrently for pagination metadata.
 */
async function runOptimizedQuery(prisma, filter) {
  const where = buildApprovedEventWhere(filter);
  const skip = (filter.page - 1) * filter.limit;

  const [rawRows, total] = await Promise.all([
    prisma.event.findMany({
      where,
      select: PUBLIC_EVENT_SELECT,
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
      'SELECT id, title, description, dateTime, location, capacity, bookedSeats, status FROM events WHERE status = ? AND location = ? AND dateTime BETWEEN ? AND ? ORDER BY dateTime ASC, id ASC LIMIT ? OFFSET ? (+ COUNT(*))',
  };
}

module.exports = {
  runOptimizedQuery,
};
