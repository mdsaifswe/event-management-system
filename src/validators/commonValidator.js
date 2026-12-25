const AppError = require('../utils/AppError');

function parsePositiveIntId(rawId, fieldName = 'id') {
  const parsed = Number(rawId);
  if (!/^\d+$/.test(String(rawId)) || !Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AppError(`Invalid ${fieldName}. It must be a positive integer.`, 400, 'INVALID_ID');
  }
  return parsed;
}

module.exports = {
  parsePositiveIntId,
};
