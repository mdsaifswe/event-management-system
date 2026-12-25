const express = require('express');
const adminController = require('../controllers/adminController');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, authorizeRoles('ADMIN'));

router.get('/events/pending', adminController.listPendingEvents);
router.get('/events', adminController.listAllEvents);
router.patch('/events/:id/approve', adminController.approveEvent);

module.exports = router;
