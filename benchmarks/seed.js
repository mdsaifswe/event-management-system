require('dotenv').config();
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const TOTAL_EVENTS = Number.parseInt(process.env.BENCHMARK_EVENT_COUNT, 10) || 12000;
const BATCH_SIZE = 500;

const LOCATIONS = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
  'Kolkata',
  'Ahmedabad',
  'Jaipur',
  'Kochi',
  'Chandigarh',
  'Indore',
];

const CATEGORIES = [
  'Cloud Architecture Summit',
  'Backend Engineering Meetup',
  'Database Performance Workshop',
  'API Security Conference',
  'DevOps Automation Forum',
  'Distributed Systems Bootcamp',
  'Node.js Production Deep Dive',
  'MySQL Internals Seminar',
];

function buildDescription(index, category, location) {
  return [
    `Join experienced engineers in ${location} for session #${index} of the ${category}.`,
    'This practical workshop covers real-world system design patterns, query optimization,',
    'transaction isolation, concurrency safety, observability, and production debugging techniques.',
    'Attendees will review realistic case studies, benchmark database workloads, and participate',
    'in structured Q&A sessions with senior backend practitioners.',
  ].join(' ');
}

function deterministicDate(index) {
  // Deterministic spread across 60 days starting 2027-01-15 UTC.
  const baseMs = Date.UTC(2027, 0, 15, 10, 0, 0);
  const dayOffset = index % 60;
  const hourOffset = index % 8;
  return new Date(baseMs + dayOffset * 24 * 60 * 60 * 1000 + hourOffset * 60 * 60 * 1000);
}

async function seedBenchmarkDataset() {
  console.log(`Seeding benchmark dataset (${TOTAL_EVENTS} events)...`);

  const creatorEmail = 'benchmark-seeder@example.com';
  let creator = await prisma.user.findUnique({
    where: { email: creatorEmail },
    select: { id: true },
  });

  if (!creator) {
    const hashedPassword = await bcrypt.hash('BenchmarkSeedPass123!', 10);
    creator = await prisma.user.create({
      data: {
        name: 'Benchmark Seeder',
        email: creatorEmail,
        password: hashedPassword,
        role: 'USER',
      },
      select: { id: true },
    });
  }

  const existingCount = await prisma.event.count({
    where: { createdBy: creator.id },
  });

  if (existingCount > 0) {
    console.log(`Clearing ${existingCount} existing benchmark events before re-seeding...`);
    await prisma.event.deleteMany({ where: { createdBy: creator.id } });
  }

  const now = new Date();
  let inserted = 0;

  while (inserted < TOTAL_EVENTS) {
    const batchCount = Math.min(BATCH_SIZE, TOTAL_EVENTS - inserted);
    const rows = [];

    for (let i = 0; i < batchCount; i += 1) {
      const idx = inserted + i + 1;
      const location = LOCATIONS[idx % LOCATIONS.length];
      const category = CATEGORIES[idx % CATEGORIES.length];
      const status = (idx + Math.floor(idx / LOCATIONS.length)) % 4 === 0 ? 'PENDING' : 'APPROVED';
      const capacity = 50 + (idx % 200);
      const bookedSeats = idx % 20;

      rows.push({
        title: `${category} - ${location} #${idx}`,
        description: buildDescription(idx, category, location),
        dateTime: deterministicDate(idx),
        location,
        capacity,
        bookedSeats,
        status,
        createdBy: creator.id,
        createdAt: now,
        updatedAt: now,
      });
    }

    await prisma.event.createMany({ data: rows });
    inserted += batchCount;

    if (inserted % 2000 === 0 || inserted === TOTAL_EVENTS) {
      console.log(`Inserted ${inserted}/${TOTAL_EVENTS} benchmark events...`);
    }
  }

  const totalInDb = await prisma.event.count();
  console.log(`Benchmark seeding complete. Total events in database: ${totalInDb}`);
}

seedBenchmarkDataset()
  .catch((error) => {
    console.error('Failed to seed benchmark dataset:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
