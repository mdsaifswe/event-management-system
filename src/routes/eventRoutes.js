const express = require('express');
const eventController = require('../controllers/eventController');
const registrationController = require('../controllers/registrationController');
const { authenticate, optionalAuthenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/', eventController.listEvents);
router.post('/', authenticate, eventController.createEvent);
router.get('/:id', optionalAuthenticate, eventController.getEventById);
router.patch('/:id', authenticate, eventController.updateEvent);
router.delete('/:id', authenticate, eventController.deleteEvent);

router.post('/:id/register', authenticate, registrationController.registerForEvent);
router.delete('/:id/register', authenticate, registrationController.cancelRegistration);

module.exports = router;
