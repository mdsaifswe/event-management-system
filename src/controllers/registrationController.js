const asyncHandler = require('../utils/asyncHandler');
const { parsePositiveIntId } = require('../validators/commonValidator');
const { validateEventListQuery } = require('../validators/eventValidator');
const registrationService = require('../services/registrationService');

const registerForEvent = asyncHandler(async (req, res) => {
  const eventId = parsePositiveIntId(req.params.id, 'event id');
  const result = await registrationService.registerForEvent(eventId, req.user.id);

  res.status(201).json({
    success: true,
    message: 'Successfully registered for the event.',
    data: result,
  });
});

const cancelRegistration = asyncHandler(async (req, res) => {
  const eventId = parsePositiveIntId(req.params.id, 'event id');
  const result = await registrationService.cancelRegistration(eventId, req.user.id);

  res.status(200).json({
    success: true,
    message: 'Registration cancelled successfully.',
    data: result,
  });
});

const listMyRegistrations = asyncHandler(async (req, res) => {
  const query = validateEventListQuery(req.query);
  const result = await registrationService.listUserRegistrations(req.user.id, query);

  res.status(200).json({
    success: true,
    data: result,
  });
});

module.exports = {
  registerForEvent,
  cancelRegistration,
  listMyRegistrations,
};
