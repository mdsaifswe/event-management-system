const AppError = require('../utils/AppError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateRegisterInput(body = {}) {
  const errors = [];
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!name || name.length < 2 || name.length > 120) {
    errors.push('name must be between 2 and 120 characters.');
  }
  if (!email || email.length > 191 || !EMAIL_REGEX.test(email)) {
    errors.push('A valid email address is required.');
  }
  if (!password || password.length < 8 || password.length > 128) {
    errors.push('password must be between 8 and 128 characters.');
  }

  if (errors.length > 0) {
    throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', errors);
  }

  return { name, email, password };
}

function validateLoginInput(body = {}) {
  const errors = [];
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !EMAIL_REGEX.test(email)) {
    errors.push('A valid email address is required.');
  }
  if (!password) {
    errors.push('password is required.');
  }

  if (errors.length > 0) {
    throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', errors);
  }

  return { email, password };
}

module.exports = {
  validateRegisterInput,
  validateLoginInput,
};
