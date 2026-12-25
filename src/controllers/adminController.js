const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { parsePositiveIntId } = require('../validators/commonValidator');
const { validateEventListQuery } = require('../validators/eventValidator');
const adminService = require('../services/adminService');

const listPendingEvents = asyncHandler(async (req, res) => {
  const query = validateEventListQuery(req.query);
  const result = await adminService.listPendingEvents(query);

  res.status(200).json({
    success: true,
    data: result,
  });
});

const listAllEvents = asyncHandler(async (req, res) => {
  const query = validateEventListQuery(req.query);

  if (req.query.status !== undefined && req.query.status !== '') {
    const normalizedStatus = String(req.query.status).trim().toUpperCase();
    if (normalizedStatus !== 'PENDING' && normalizedStatus !== 'APPROVED') {
      throw new AppError(
        'status filter must be either PENDING or APPROVED.',
        400,
        'VALIDATION_ERROR'
      );
    }
    query.status = normalizedStatus;
  }

  const result = await adminService.listAllEvents(query);

  res.status(200).json({
    success: true,
    data: result,
  });
});

const approveEvent = asyncHandler(async (req, res) => {
  const eventId = parsePositiveIntId(req.params.id, 'event id');
  const event = await adminService.approveEvent(eventId);

  res.status(200).json({
    success: true,
    message: 'Event approved successfully.',
    data: { event },
  });
});

module.exports = {
  listPendingEvents,
  listAllEvents,
  approveEvent,
};
