const AppError = require('../utils/AppError');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

function parseDateTime(value, fieldName = 'dateTime') {
  if (typeof value !== 'string' && !(value instanceof Date)) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
}

function parsePositiveInteger(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function validateCreateEventInput(body = {}) {
  const errors = [];
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const location = typeof body.location === 'string' ? body.location.trim() : '';
  const dateTime = parseDateTime(body.dateTime);
  const capacity = parsePositiveInteger(body.capacity);

  if (!title || title.length > 200) {
    errors.push('title is required and must be at most 200 characters.');
  }
  if (!description) {
    errors.push('description is required.');
  }
  if (!location || location.length > 191) {
    errors.push('location is required and must be at most 191 characters.');
  }
  if (!dateTime) {
    errors.push('dateTime must be a valid ISO date/time string.');
  } else if (dateTime.getTime() <= Date.now()) {
    errors.push('dateTime must be in the future.');
  }
  if (capacity === null) {
    errors.push('capacity must be a positive integer.');
  }

  if (errors.length > 0) {
    throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', errors);
  }

  return { title, description, location, dateTime, capacity };
}

function validateUpdateEventInput(body = {}) {
  if (!body || typeof body !== 'object') {
    throw new AppError('Invalid request body.', 400, 'VALIDATION_ERROR');
  }

  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    throw new AppError(
      'Event status cannot be modified through the update endpoint.',
      403,
      'STATUS_UPDATE_FORBIDDEN'
    );
  }

  if (Object.prototype.hasOwnProperty.call(body, 'bookedSeats')) {
    throw new AppError(
      'bookedSeats cannot be modified directly.',
      400,
      'BOOKED_SEATS_UPDATE_FORBIDDEN'
    );
  }

  const errors = [];
  const data = {};

  if (Object.prototype.hasOwnProperty.call(body, 'title')) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 200) {
      errors.push('title must be a non-empty string of at most 200 characters.');
    } else {
      data.title = title;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'description')) {
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (!description) {
      errors.push('description must be a non-empty string.');
    } else {
      data.description = description;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'location')) {
    const location = typeof body.location === 'string' ? body.location.trim() : '';
    if (!location || location.length > 191) {
      errors.push('location must be a non-empty string of at most 191 characters.');
    } else {
      data.location = location;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'dateTime')) {
    const dateTime = parseDateTime(body.dateTime);
    if (!dateTime) {
      errors.push('dateTime must be a valid ISO date/time string.');
    } else if (dateTime.getTime() <= Date.now()) {
      errors.push('dateTime must be in the future.');
    } else {
      data.dateTime = dateTime;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'capacity')) {
    const capacity = parsePositiveInteger(body.capacity);
    if (capacity === null) {
      errors.push('capacity must be a positive integer.');
    } else {
      data.capacity = capacity;
    }
  }

  if (errors.length > 0) {
    throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', errors);
  }

  if (Object.keys(data).length === 0) {
    throw new AppError(
      'At least one valid updatable field must be provided.',
      400,
      'VALIDATION_ERROR'
    );
  }

  return data;
}

function validateEventListQuery(query = {}) {
  const errors = [];
  let page = DEFAULT_PAGE;
  let limit = DEFAULT_LIMIT;

  if (query.page !== undefined) {
    const parsedPage = parsePositiveInteger(query.page);
    if (parsedPage === null) {
      errors.push('page must be a positive integer.');
    } else {
      page = parsedPage;
    }
  }

  if (query.limit !== undefined) {
    const parsedLimit = parsePositiveInteger(query.limit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      errors.push(`limit must be a positive integer between 1 and ${MAX_LIMIT}.`);
    } else {
      limit = parsedLimit;
    }
  }

  const location =
    typeof query.location === 'string' && query.location.trim().length > 0
      ? query.location.trim()
      : undefined;

  let dateFrom;
  let dateTo;

  if (query.date !== undefined && String(query.date).trim() !== '') {
    const rawDate = String(query.date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      errors.push('date must be in YYYY-MM-DD format.');
    } else {
      const start = new Date(`${rawDate}T00:00:00.000Z`);
      if (Number.isNaN(start.getTime())) {
        errors.push('date must be a valid calendar date.');
      } else {
        const end = new Date(`${rawDate}T23:59:59.999Z`);
        dateFrom = start;
        dateTo = end;
      }
    }
  }

  if (query.startDate !== undefined && String(query.startDate).trim() !== '') {
    const parsedStart = parseDateTime(String(query.startDate).trim());
    if (!parsedStart) {
      errors.push('startDate must be a valid ISO date/time string.');
    } else {
      dateFrom = parsedStart;
    }
  }

  if (query.endDate !== undefined && String(query.endDate).trim() !== '') {
    const parsedEnd = parseDateTime(String(query.endDate).trim());
    if (!parsedEnd) {
      errors.push('endDate must be a valid ISO date/time string.');
    } else {
      dateTo = parsedEnd;
    }
  }

  if (dateFrom && dateTo && dateFrom > dateTo) {
    errors.push('startDate must be earlier than or equal to endDate.');
  }

  if (errors.length > 0) {
    throw new AppError('Invalid query parameters.', 400, 'VALIDATION_ERROR', errors);
  }

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    location,
    dateFrom,
    dateTo,
  };
}

module.exports = {
  validateCreateEventInput,
  validateUpdateEventInput,
  validateEventListQuery,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
};
