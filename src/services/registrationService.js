const prisma = require('../config/prisma');
const AppError = require('../utils/AppError');

async function registerForEvent(eventId, userId) {
  const now = new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      const event = await tx.event.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          title: true,
          status: true,
          dateTime: true,
          capacity: true,
          bookedSeats: true,
        },
      });

      if (!event) {
        throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');
      }

      if (event.status !== 'APPROVED') {
        throw new AppError(
          'Registrations are only allowed for approved events.',
          400,
          'EVENT_NOT_APPROVED'
        );
      }

      if (event.dateTime.getTime() <= now.getTime()) {
        throw new AppError(
          'Registrations are not allowed for past events.',
          400,
          'EVENT_PAST'
        );
      }

      // Check existing registration early for clearer feedback,
      // while still relying on the composite UNIQUE(userId, eventId) constraint for race safety.
      const existingRegistration = await tx.registration.findUnique({
        where: {
          userId_eventId: {
            userId,
            eventId,
          },
        },
        select: { id: true },
      });

      if (existingRegistration) {
        throw new AppError(
          'You are already registered for this event.',
          409,
          'ALREADY_REGISTERED'
        );
      }

      // Atomic conditional seat reservation in MySQL.
      // InnoDB row-level locking ensures concurrent requests cannot exceed capacity.
      const affectedRows = await tx.$executeRaw`
        UPDATE events
        SET bookedSeats = bookedSeats + 1, updatedAt = ${now}
        WHERE id = ${eventId}
          AND status = 'APPROVED'
          AND dateTime > ${now}
          AND bookedSeats < capacity
      `;

      if (Number(affectedRows) === 0) {
        throw new AppError('Event is full or no longer open for registration.', 409, 'EVENT_FULL');
      }

      const registration = await tx.registration.create({
        data: {
          userId,
          eventId,
        },
        select: {
          id: true,
          userId: true,
          eventId: true,
          registeredAt: true,
        },
      });

      const updatedEvent = await tx.event.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          title: true,
          capacity: true,
          bookedSeats: true,
        },
      });

      return {
        registration,
        event: {
          ...updatedEvent,
          availableSeats: Math.max(0, updatedEvent.capacity - updatedEvent.bookedSeats),
        },
      };
    });
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    if (err.code === 'P2002') {
      throw new AppError(
        'You are already registered for this event.',
        409,
        'ALREADY_REGISTERED'
      );
    }
    throw err;
  }
}

async function cancelRegistration(eventId, userId) {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const deleted = await tx.registration.deleteMany({
      where: {
        userId,
        eventId,
      },
    });

    if (deleted.count === 0) {
      throw new AppError(
        'Registration not found for this event.',
        404,
        'REGISTRATION_NOT_FOUND'
      );
    }

    const affectedRows = await tx.$executeRaw`
      UPDATE events
      SET bookedSeats = bookedSeats - 1, updatedAt = ${now}
      WHERE id = ${eventId}
        AND bookedSeats > 0
    `;

    if (Number(affectedRows) !== 1) {
      throw new AppError(
        'Unable to update event seat count consistently.',
        409,
        'SEAT_COUNT_INCONSISTENT'
      );
    }

    const updatedEvent = await tx.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        capacity: true,
        bookedSeats: true,
      },
    });

    return {
      cancelledEventId: eventId,
      event: updatedEvent
        ? {
            ...updatedEvent,
            availableSeats: Math.max(0, updatedEvent.capacity - updatedEvent.bookedSeats),
          }
        : null,
    };
  });
}

async function listUserRegistrations(userId, query) {
  const where = { userId };

  const [registrations, total] = await Promise.all([
    prisma.registration.findMany({
      where,
      select: {
        id: true,
        registeredAt: true,
        event: {
          select: {
            id: true,
            title: true,
            description: true,
            dateTime: true,
            location: true,
            capacity: true,
            bookedSeats: true,
            status: true,
          },
        },
      },
      orderBy: [{ registeredAt: 'desc' }, { id: 'desc' }],
      skip: query.skip,
      take: query.limit,
    }),
    prisma.registration.count({ where }),
  ]);

  const totalPages = Math.ceil(total / query.limit);

  return {
    registrations: registrations.map((reg) => ({
      id: reg.id,
      registeredAt: reg.registeredAt,
      event: {
        ...reg.event,
        availableSeats: Math.max(0, reg.event.capacity - reg.event.bookedSeats),
      },
    })),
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

module.exports = {
  registerForEvent,
  cancelRegistration,
  listUserRegistrations,
};
