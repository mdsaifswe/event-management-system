const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../src/app');
const prisma = require('../src/config/prisma');

async function resetDatabase() {
  await prisma.registration.deleteMany();
  await prisma.event.deleteMany();
  await prisma.user.deleteMany();
}

async function createUserAndLogin({ name, email, password = 'Password123!', role = 'USER' }) {
  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      name,
      email: email.toLowerCase(),
      password: hashedPassword,
      role,
    },
    select: { id: true, name: true, email: true, role: true },
  });

  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email, password });

  return {
    user,
    token: loginRes.body.data.token,
  };
}

function futureIsoDate(daysFromNow = 30) {
  return new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000).toISOString();
}

module.exports = {
  app,
  prisma,
  resetDatabase,
  createUserAndLogin,
  futureIsoDate,
};
