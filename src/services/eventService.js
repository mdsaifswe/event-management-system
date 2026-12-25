const prisma = require('../config/prisma');
const AppError = require('../utils/AppError');
const { formatEvent, formatPublicEvent } = require('../utils/eventFormatter');

const PUBLIC_EVENT_SELECT = {
  id: true,
  title: true,
  description: true,
  dateTime: true,
  location: true,
  capacity: true,
  bookedSeats: true,
  status: true,
};

const OWNER_EVENT_SELECT = {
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
};

function buildApprovedEventWhere({ location, dateFrom, dateTo }) {
  const where = { status: 'APPROVED' };

  if (location) {
    where.location = location;
  }

  if (dateFrom || dateTo) {
    where.dateTime = {};
    if (dateFrom) {
      where.dateTime.gte = dateFrom;
    }
    if (dateTo) {
      where.dateTime.lte = dateTo;
    }
  }

  return where;
}

async function createEvent(userId, input) {
  const event = await prisma.event.create({
    data: {
      title: input.title,
      description: input.description,
      dateTime: input.dateTime,
      location: input.location,
      capacity: input.capacity,
      bookedSeats: 0,
      status: 'PENDING',
      createdBy: userId,
    },
    select: OWNER_EVENT_SELECT,
  });

  return formatEvent(event);
}

async function listApprovedEvents(query) {
  const where = buildApprovedEventWhere(query);

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      select: PUBLIC_EVENT_SELECT,
      orderBy: [{ dateTime: 'asc' }, { id: 'asc' }],
      skip: query.skip,
      take: query.limit,
    }),
    prisma.event.count({ where }),
  ]);

  const totalPages = Math.ceil(total / query.limit);

  return {
    events: events.map(formatPublicEvent),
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

async function getEventById(eventId, requestingUser) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      ...OWNER_EVENT_SELECT,
      creator: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!event) {
    throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');
  }

  if (event.status !== 'APPROVED') {
    const isOwner = requestingUser && requestingUser.id === event.createdBy;
    const isAdmin = requestingUser && requestingUser.role === 'ADMIN';
    if (!isOwner && !isAdmin) {
      throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');
    }
  }

  return formatEvent(event);
}

async function listUserEvents(userId, query) {
  const where = { createdBy: userId };

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      select: OWNER_EVENT_SELECT,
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

async function updateEvent(eventId, userId, input) {
  const existing = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      createdBy: true,
      bookedSeats: true,
    },
  });

  if (!existing) {
    throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');
  }

  if (existing.createdBy !== userId) {
    throw new AppError('You can only update events you created.', 403, 'FORBIDDEN');
  }

  if (input.capacity !== undefined && input.capacity < existing.bookedSeats) {
    throw new AppError(
      `Capacity cannot be reduced below existing booked seats (${existing.bookedSeats}).`,
      400,
      'CAPACITY_BELOW_BOOKED_SEATS'
    );
  }

  const updated = await prisma.event.update({
    where: { id: eventId },
    data: input,
    select: OWNER_EVENT_SELECT,
  });

  return formatEvent(updated);
}

async function deleteEvent(eventId, userId) {
  const existing = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, createdBy: true },
  });

  if (!existing) {
    throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');
  }

  if (existing.createdBy !== userId) {
    throw new AppError('You can only delete events you created.', 403, 'FORBIDDEN');
  }

  await prisma.event.delete({ where: { id: eventId } });
  return { deletedId: eventId };
}

module.exports = {
  PUBLIC_EVENT_SELECT,
  OWNER_EVENT_SELECT,
  buildApprovedEventWhere,
  createEvent,
  listApprovedEvents,
  getEventById,
  listUserEvents,
  updateEvent,
  deleteEvent,
};
