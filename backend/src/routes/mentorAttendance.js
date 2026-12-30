'use strict';
const express = require('express');
const { authenticateToken, checkRole } = require('../middleware');
const controller = require('../controllers/mentorAttendanceController');
const { mentorAttendanceSiteScope } = require('../middleware/mentorAttendanceSiteScope');

const router = express.Router();

router.use(authenticateToken, mentorAttendanceSiteScope);
router.get('/mine', controller.getMine);
router.get('/mine/status', controller.getCheckInStatus);
router.post('/mine/entry', controller.registerMyEntry);
router.use(checkRole('superadmin', 'admin'));
router.get('/season', controller.getSeasonDashboard);
router.get('/dashboard', controller.getDashboard);
router.get('/', controller.getByDate);
router.post('/scan', controller.registerFromQR);

module.exports = router;
