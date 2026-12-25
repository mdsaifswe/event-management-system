const request = require('supertest');
const { app, prisma, resetDatabase, createUserAndLogin, futureIsoDate } = require('./helpers');

describe('Event Registration and Cancellation', () => {
  let creator;
  let attendee1;
  let attendee2;
  let admin;

  beforeEach(async () => {
    await resetDatabase();
    creator = await createUserAndLogin({ name: 'Creator', email: 'creator@example.com' });
    attendee1 = await createUserAndLogin({ name: 'Attendee 1', email: 'att1@example.com' });
    attendee2 = await createUserAndLogin({ name: 'Attendee 2', email: 'att2@example.com' });
    admin = await createUserAndLogin({ name: 'Admin', email: 'admin@example.com', role: 'ADMIN' });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function createApprovedEvent(capacity = 1, daysFromNow = 10) {
    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${creator.token}`)
      .send({
        title: 'Capacity Event',
        description: 'Testing registration rules.',
        dateTime: futureIsoDate(daysFromNow),
        location: 'Delhi',
        capacity,
      });
    const eventId = res.body.data.event.id;
    await request(app)
      .patch(`/api/admin/events/${eventId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);
    return eventId;
  }

  test('prevents registering for pending events and past events', async () => {
    const pendingRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${creator.token}`)
      .send({
        title: 'Pending Event',
        description: 'Not yet approved.',
        dateTime: futureIsoDate(10),
        location: 'Pune',
        capacity: 10,
      });
    const pendingId = pendingRes.body.data.event.id;

    const pendingReg = await request(app)
      .post(`/api/events/${pendingId}/register`)
      .set('Authorization', `Bearer ${attendee1.token}`);
    expect(pendingReg.status).toBe(400);

    const pastEvent = await prisma.event.create({
      data: {
        title: 'Past Event',
        description: 'Already ended.',
        dateTime: new Date(Date.now() - 24 * 60 * 60 * 1000),
        location: 'Pune',
        capacity: 10,
        bookedSeats: 0,
        status: 'APPROVED',
        createdBy: creator.user.id,
      },
    });

    const pastReg = await request(app)
      .post(`/api/events/${pastEvent.id}/register`)
      .set('Authorization', `Bearer ${attendee1.token}`);
    expect(pastReg.status).toBe(400);
  });

  test('prevents duplicate registration, enforces capacity, and frees seat on cancellation', async () => {
    const eventId = await createApprovedEvent(1);

    const first = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee1.token}`);
    expect(first.status).toBe(201);
    expect(first.body.data.event.bookedSeats).toBe(1);
    expect(first.body.data.event.availableSeats).toBe(0);

    // Duplicate registration by same user
    const dup = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee1.token}`);
    expect(dup.status).toBe(409);

    // Capacity exceeded by second user
    const full = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee2.token}`);
    expect(full.status).toBe(409);

    // Non-registered user cancelling does not modify bookedSeats
    const invalidCancel = await request(app)
      .delete(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee2.token}`);
    expect(invalidCancel.status).toBe(404);

    // Registered user cancels -> frees seat
    const cancel = await request(app)
      .delete(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee1.token}`);
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.event.bookedSeats).toBe(0);

    // Cancelled seat can be registered again
    const rereg = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee2.token}`);
    expect(rereg.status).toBe(201);
    expect(rereg.body.data.event.bookedSeats).toBe(1);

    const myRegs = await request(app)
      .get('/api/users/my-registrations')
      .set('Authorization', `Bearer ${attendee2.token}`);
    expect(myRegs.status).toBe(200);
    expect(myRegs.body.data.registrations).toHaveLength(1);
  });

  test('prevents reducing capacity below existing bookedSeats', async () => {
    const eventId = await createApprovedEvent(5);
    await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee1.token}`);
    await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${attendee2.token}`);

    const reduceTooLow = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${creator.token}`)
      .send({ capacity: 1 });
    expect(reduceTooLow.status).toBe(400);
  });
});
