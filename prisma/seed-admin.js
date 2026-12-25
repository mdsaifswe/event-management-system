require('dotenv').config();
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const SALT_ROUNDS = 10;

async function seedAdmin() {
  const name = process.env.ADMIN_NAME || 'System Administrator';
  const email = (process.env.ADMIN_EMAIL || 'admin@example.com').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!password || password.length < 8) {
    throw new Error(
      'ADMIN_PASSWORD must be set in your environment and be at least 8 characters long.'
    );
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true },
  });

  if (existing) {
    if (existing.role === 'ADMIN') {
      console.log(`Admin user already exists: ${existing.email} (id=${existing.id})`);
      return;
    }

    const updated = await prisma.user.update({
      where: { email },
      data: { role: 'ADMIN' },
      select: { id: true, email: true, role: true },
    });
    console.log(`Promoted existing user to ADMIN: ${updated.email} (id=${updated.id})`);
    return;
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
  const admin = await prisma.user.create({
    data: {
      name,
      email,
      password: hashedPassword,
      role: 'ADMIN',
    },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });

  console.log(`Created initial ADMIN user: ${admin.email} (id=${admin.id})`);
}

seedAdmin()
  .catch((error) => {
    console.error('Failed to seed admin user:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
