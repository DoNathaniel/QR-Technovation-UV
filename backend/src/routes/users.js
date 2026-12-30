'use strict';
const express = require('express');
const userController = require('../controllers/userController');
const { authenticateToken, checkRole } = require('../middleware');
const { userSiteScope } = require('../middleware/userSiteScope');

const router = express.Router();
router.use(authenticateToken, userSiteScope);

router.get('/', authenticateToken, checkRole('superadmin', 'admin'), userController.getAll);
router.get('/me/qr', authenticateToken, userController.getOwnQR);
router.get('/sites', authenticateToken, checkRole('superadmin', 'admin'), userController.listManageableSites);
router.post('/', authenticateToken, checkRole('superadmin', 'admin'), userController.create);
router.put('/:id', authenticateToken, checkRole('superadmin', 'admin'), userController.update);
router.put('/:id/sites', authenticateToken, checkRole('superadmin', 'admin'), userController.setUserSites);
router.post('/:id/generate-qr', authenticateToken, checkRole('superadmin', 'admin'), userController.generateMentorQRForUser);
router.post('/:id/resend-qr', authenticateToken, checkRole('superadmin', 'admin'), userController.resendMentorQR);
router.delete('/:id', authenticateToken, checkRole('superadmin'), userController.remove);

module.exports = router;
