const asyncHandler = require('../utils/asyncHandler');
const { parsePositiveIntId } = require('../validators/commonValidator');
const {
  validateCreateEventInput,
  validateUpdateEventInput,
  validateEventListQuery,
} = require('../validators/eventValidator');
const eventService = require('../services/eventService');

const createEvent = asyncHandler(async (req, res) => {
  const input = validateCreateEventInput(req.body);
  const event = await eventService.createEvent(req.user.id, input);

  res.status(201).json({
    success: true,
    message: 'Event created successfully and is pending admin approval.',
    data: { event },
  });
});

const listEvents = asyncHandler(async (req, res) => {
  const query = validateEventListQuery(req.query);
  const result = await eventService.listApprovedEvents(query);

  res.status(200).json({
    success: true,
    data: result,
  });
});

const getEventById = asyncHandler(async (req, res) => {
  const eventId = parsePositiveIntId(req.params.id, 'event id');
  const event = await eventService.getEventById(eventId, req.user);

  res.status(200).json({
    success: true,
    data: { event },
  });
});

const listMyEvents = asyncHandler(async (req, res) => {
  const query = validateEventListQuery(req.query);
  const result = await eventService.listUserEvents(req.user.id, query);

  res.status(200).json({
    success: true,
    data: result,
  });
});

const updateEvent = asyncHandler(async (req, res) => {
  const eventId = parsePositiveIntId(req.params.id, 'event id');
  const input = validateUpdateEventInput(req.body);
  const event = await eventService.updateEvent(eventId, req.user.id, input);

  res.status(200).json({
    success: true,
    message: 'Event updated successfully.',
    data: { event },
  });
});

const deleteEvent = asyncHandler(async (req, res) => {
  const eventId = parsePositiveIntId(req.params.id, 'event id');
  const result = await eventService.deleteEvent(eventId, req.user.id);

  res.status(200).json({
    success: true,
    message: 'Event deleted successfully.',
    data: result,
  });
});

module.exports = {
  createEvent,
  listEvents,
  getEventById,
  listMyEvents,
  updateEvent,
  deleteEvent,
};
