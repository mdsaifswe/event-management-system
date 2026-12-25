const prisma = require('../config/prisma');
const AppError = require('../utils/AppError');
const { formatEvent } = require('../utils/eventFormatter');

const ADMIN_EVENT_SELECT = {
  id: true,
  title: true,
  description: true,
  dateTime: true,
  location: true,
  capacity: true,
  bookedSeats: true,
  status: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  creator: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
};

async function listPendingEvents(query) {
  const where = { status: 'PENDING' };

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      select: ADMIN_EVENT_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: query.skip,
      take: query.limit,
    }),
    prisma.event.count({ where }),
  ]);

  const totalPages = Math.ceil(total / query.limit);

  return {
    events: events.map(formatEvent),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNextPage: query.page < totalPages,
      hasPreviousPage: query.page > 1,
    },
  };
}

async function listAllEvents(query) {
  const where = {};

  if (query.status === 'PENDING' || query.status === 'APPROVED') {
    where.status = query.status;
  }

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      select: ADMIN_EVENT_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: query.skip,
      take: query.limit,
    }),
    prisma.event.count({ where }),
  ]);

  const totalPages = Math.ceil(total / query.limit);

  return {
    events: events.map(formatEvent),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNextPage: query.page < totalPages,
      hasPreviousPage: query.page > 1,
    },
  };
}

async function approveEvent(eventId) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, status: true },
  });

  if (!event) {
    throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');
  }

  if (event.status === 'APPROVED') {
    throw new AppError('Event is already approved.', 409, 'ALREADY_APPROVED');
  }

  const updated = await prisma.event.update({
    where: { id: eventId },
    data: { status: 'APPROVED' },
    select: ADMIN_EVENT_SELECT,
  });

  return formatEvent(updated);
}

module.exports = {
  listPendingEvents,
  listAllEvents,
  approveEvent,
};
