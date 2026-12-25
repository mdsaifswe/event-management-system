const app = require('./src/app');
const { config, assertRequiredConfig } = require('./src/config/env');
const prisma = require('./src/config/prisma');

async function startServer() {
  assertRequiredConfig();
  await prisma.$connect();

  const server = app.listen(config.port, () => {
    console.log(`Event Management System API listening on http://localhost:${config.port}`);
  });

  const shutdown = async (signal) => {
    console.log(`\n${signal} received. Closing server and database connections...`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
