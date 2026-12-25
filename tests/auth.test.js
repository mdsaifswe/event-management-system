const request = require('supertest');
const { app, prisma, resetDatabase, createUserAndLogin } = require('./helpers');

describe('Authentication and Authorization', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('registers a new user with default USER role and hides password hash', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'StrongPassword123!',
      role: 'ADMIN', // Must be ignored
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('alice@example.com');
    expect(res.body.data.user.role).toBe('USER');
    expect(res.body.data.user.password).toBeUndefined();
  });

  test('rejects duplicate email registration', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'StrongPassword123!',
    });

    const dup = await request(app).post('/api/auth/register').send({
      name: 'Alice Clone',
      email: 'alice@example.com',
      password: 'StrongPassword123!',
    });

    expect(dup.status).toBe(409);
    expect(dup.body.success).toBe(false);
  });

  test('logs in successfully and returns JWT', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Bob',
      email: 'bob@example.com',
      password: 'StrongPassword123!',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'StrongPassword123!',
    });

    expect(res.status).toBe(200);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.password).toBeUndefined();
  });

  test('rejects incorrect password', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Bob',
      email: 'bob@example.com',
      password: 'StrongPassword123!',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword123!',
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  test('rejects missing or invalid JWT on protected routes', async () => {
    const noToken = await request(app).get('/api/users/my-events');
    expect(noToken.status).toBe(401);

    const badToken = await request(app)
      .get('/api/users/my-events')
      .set('Authorization', 'Bearer not-a-real-jwt');
    expect(badToken.status).toBe(401);
  });

  test('restricts admin endpoints to ADMIN role', async () => {
    const regular = await createUserAndLogin({
      name: 'Regular User',
      email: 'user@example.com',
      role: 'USER',
    });
    const admin = await createUserAndLogin({
      name: 'Admin User',
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    const userRes = await request(app)
      .get('/api/admin/events/pending')
      .set('Authorization', `Bearer ${regular.token}`);
    expect(userRes.status).toBe(403);

    const adminRes = await request(app)
      .get('/api/admin/events/pending')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminRes.status).toBe(200);
  });
});
