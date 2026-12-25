const dotenv = require('dotenv');

dotenv.config();

const config = {
  port: Number.parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  bcryptSaltRounds: 10,
};

function assertRequiredConfig() {
  if (!config.jwtSecret) {
    throw new Error('JWT_SECRET environment variable is required.');
  }
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }
}

module.exports = {
  config,
  assertRequiredConfig,
};
