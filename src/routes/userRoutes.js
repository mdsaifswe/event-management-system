const express = require('express');
const eventController = require('../controllers/eventController');
const registrationController = require('../controllers/registrationController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);

router.get('/my-events', eventController.listMyEvents);
router.get('/my-registrations', registrationController.listMyRegistrations);

module.exports = router;
