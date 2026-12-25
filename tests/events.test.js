const request = require('supertest');
const { app, prisma, resetDatabase, createUserAndLogin, futureIsoDate } = require('./helpers');

describe('Events, Ownership, Filtering, Pagination, and Approval Workflow', () => {
  let userA;
  let userB;
  let admin;

  beforeEach(async () => {
    await resetDatabase();
    userA = await createUserAndLogin({ name: 'User A', email: 'a@example.com' });
    userB = await createUserAndLogin({ name: 'User B', email: 'b@example.com' });
    admin = await createUserAndLogin({ name: 'Admin', email: 'admin@example.com', role: 'ADMIN' });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('creates events as PENDING and hides them from public listing until admin approves', async () => {
    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'API Design Talk',
        description: 'Practical REST API engineering talk.',
        dateTime: futureIsoDate(20),
        location: 'Bengaluru',
        capacity: 50,
      });

    expect(createRes.status).toBe(201);
    const eventId = createRes.body.data.event.id;
    expect(createRes.body.data.event.status).toBe('PENDING');

    // Public listing must not expose pending event
    const publicBefore = await request(app).get('/api/events');
    expect(publicBefore.status).toBe(200);
    expect(publicBefore.body.data.events).toHaveLength(0);

    // Public single-event fetch must not expose pending event
    const singleBefore = await request(app).get(`/api/events/${eventId}`);
    expect(singleBefore.status).toBe(404);

    // Regular user cannot approve event
    const forbiddenApprove = await request(app)
      .patch(`/api/admin/events/${eventId}/approve`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(forbiddenApprove.status).toBe(403);

    // Admin approves event
    const approveRes = await request(app)
      .patch(`/api/admin/events/${eventId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.event.status).toBe('APPROVED');

    // Now visible publicly
    const publicAfter = await request(app).get('/api/events');
    expect(publicAfter.status).toBe(200);
    expect(publicAfter.body.data.events).toHaveLength(1);
    expect(publicAfter.body.data.events[0].availableSeats).toBe(50);
  });

  test('enforces ownership on update/delete and blocks status modification via PATCH', async () => {
    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({
        title: 'Original Title',
        description: 'Event description.',
        dateTime: futureIsoDate(15),
        location: 'Mumbai',
        capacity: 30,
      });
    const eventId = createRes.body.data.event.id;

    const statusTamper = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ status: 'APPROVED' });
    expect(statusTamper.status).toBe(403);

    const otherUpdate = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ title: 'Hijacked' });
    expect(otherUpdate.status).toBe(403);

    const otherDelete = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(otherDelete.status).toBe(403);

    const ownerUpdate = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ title: 'Updated Title', capacity: 40 });
    expect(ownerUpdate.status).toBe(200);
    expect(ownerUpdate.body.data.event.title).toBe('Updated Title');

    const ownerDelete = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(ownerDelete.status).toBe(200);
  });

  test('supports combined date and location filtering with pagination', async () => {
    const targetDate = '2027-06-15';
    const payloads = [
      { title: 'BLR 1', location: 'Bengaluru', dateTime: `${targetDate}T10:00:00.000Z` },
      { title: 'BLR 2', location: 'Bengaluru', dateTime: `${targetDate}T14:00:00.000Z` },
      { title: 'MUM 1', location: 'Mumbai', dateTime: `${targetDate}T10:00:00.000Z` },
      { title: 'BLR Other Day', location: 'Bengaluru', dateTime: '2027-06-20T10:00:00.000Z' },
    ];

    for (const p of payloads) {
      const created = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ ...p, description: 'Filter test event', capacity: 25 });
      await request(app)
        .patch(`/api/admin/events/${created.body.data.event.id}/approve`)
        .set('Authorization', `Bearer ${admin.token}`);
    }

    const filtered = await request(app).get(
      `/api/events?location=Bengaluru&date=${targetDate}&page=1&limit=1`
    );

    expect(filtered.status).toBe(200);
    expect(filtered.body.data.events).toHaveLength(1);
    expect(filtered.body.data.events[0].title).toBe('BLR 1');
    expect(filtered.body.data.pagination.total).toBe(2);
    expect(filtered.body.data.pagination.totalPages).toBe(2);
    expect(filtered.body.data.pagination.hasNextPage).toBe(true);
  });
});
