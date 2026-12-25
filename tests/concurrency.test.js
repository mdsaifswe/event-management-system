const request = require('supertest');
const { app, prisma, resetDatabase, createUserAndLogin, futureIsoDate } = require('./helpers');

describe('Concurrency & Transaction Safety (Real MySQL)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('simultaneous registrations never overbook an event and bookedSeats matches COUNT(registrations)', async () => {
    const capacity = 5;
    const totalUsers = 20;

    const admin = await createUserAndLogin({
      name: 'Admin',
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    const users = [];
    for (let i = 0; i < totalUsers; i += 1) {
      users.push(
        await createUserAndLogin({
          name: `User ${i}`,
          email: `concurrent-user-${i}@example.com`,
        })
      );
    }

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${users[0].token}`)
      .send({
        title: 'High Concurrency Concert',
        description: 'Only 5 seats available.',
        dateTime: futureIsoDate(15),
        location: 'Hyderabad',
        capacity,
      });

    const eventId = createRes.body.data.event.id;
    await request(app)
      .patch(`/api/admin/events/${eventId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);

    const responses = await Promise.all(
      users.map((u) =>
        request(app)
          .post(`/api/events/${eventId}/register`)
          .set('Authorization', `Bearer ${u.token}`)
      )
    );

    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(successes).toHaveLength(capacity);
    expect(conflicts).toHaveLength(totalUsers - capacity);

    const event = await prisma.event.findUnique({ where: { id: eventId } });
    const regCount = await prisma.registration.count({ where: { eventId } });

    expect(event.bookedSeats).toBe(capacity);
    expect(regCount).toBe(capacity);
  });

  test('simultaneous duplicate registration requests from same user create only one registration', async () => {
    const admin = await createUserAndLogin({
      name: 'Admin',
      email: 'admin-dup@example.com',
      role: 'ADMIN',
    });
    const user = await createUserAndLogin({
      name: 'Single User',
      email: 'single-dup@example.com',
    });

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        title: 'Duplicate Race Test',
        description: 'Testing composite unique constraint under concurrency.',
        dateTime: futureIsoDate(15),
        location: 'Chennai',
        capacity: 10,
      });

    const eventId = createRes.body.data.event.id;
    await request(app)
      .patch(`/api/admin/events/${eventId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app)
          .post(`/api/events/${eventId}/register`)
          .set('Authorization', `Bearer ${user.token}`)
      )
    );

    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    const event = await prisma.event.findUnique({ where: { id: eventId } });
    const regCount = await prisma.registration.count({ where: { eventId } });

    expect(event.bookedSeats).toBe(1);
    expect(regCount).toBe(1);
  });

  test('concurrent registrations and cancellations maintain exact bookedSeats consistency', async () => {
    const admin = await createUserAndLogin({
      name: 'Admin',
      email: 'admin-mix@example.com',
      role: 'ADMIN',
    });

    const users = [];
    for (let i = 0; i < 12; i += 1) {
      users.push(
        await createUserAndLogin({
          name: `Mix User ${i}`,
          email: `mix-${i}@example.com`,
        })
      );
    }

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${users[0].token}`)
      .send({
        title: 'Mixed Concurrency Event',
        description: 'Concurrent register and cancel operations.',
        dateTime: futureIsoDate(15),
        location: 'Pune',
        capacity: 6,
      });

    const eventId = createRes.body.data.event.id;
    await request(app)
      .patch(`/api/admin/events/${eventId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);

    // Pre-register first 4 users
    for (let i = 0; i < 4; i += 1) {
      const reg = await request(app)
        .post(`/api/events/${eventId}/register`)
        .set('Authorization', `Bearer ${users[i].token}`);
      expect(reg.status).toBe(201);
    }

    // Simultaneously cancel users 0..3 (including double-cancel on user 0) and register users 4..11
    const operations = [
      request(app)
        .delete(`/api/events/${eventId}/register`)
        .set('Authorization', `Bearer ${users[0].token}`),
      request(app)
        .delete(`/api/events/${eventId}/register`)
        .set('Authorization', `Bearer ${users[0].token}`),
      request(app)
        .delete(`/api/events/${eventId}/register`)
        .set('Authorization', `Bearer ${users[1].token}`),
      request(app)
        .delete(`/api/events/${eventId}/register`)
        .set('Authorization', `Bearer ${users[2].token}`),
      ...users.slice(4).map((u) =>
        request(app)
          .post(`/api/events/${eventId}/register`)
          .set('Authorization', `Bearer ${u.token}`)
      ),
    ];

    await Promise.all(operations);

    const event = await prisma.event.findUnique({ where: { id: eventId } });
    const regCount = await prisma.registration.count({ where: { eventId } });

    expect(event.bookedSeats).toBeGreaterThanOrEqual(0);
    expect(event.bookedSeats).toBeLessThanOrEqual(6);
    expect(event.bookedSeats).toBe(regCount);
  });
});
