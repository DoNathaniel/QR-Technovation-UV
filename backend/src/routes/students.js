'use strict';
const express = require('express');
const studentController = require('../controllers/studentController');
const { authenticateToken, checkRole } = require('../middleware');
const { studentSiteScope } = require('../middleware/studentSiteScope');

const router = express.Router();
router.use(authenticateToken, studentSiteScope);

router.get('/', authenticateToken, checkRole('superadmin', 'admin', 'voluntario'), studentController.getAll);
router.get('/:id/qr', authenticateToken, checkRole('superadmin', 'admin', 'voluntario'), studentController.getQR);
router.get('/:id', authenticateToken, checkRole('superadmin', 'admin', 'voluntario'), studentController.getById);
router.post('/', authenticateToken, checkRole('superadmin', 'admin'), studentController.create);
router.put('/:id', authenticateToken, checkRole('superadmin', 'admin'), studentController.update);
router.patch('/:id/retiro-programa', authenticateToken, checkRole('superadmin'), studentController.setRetiroPrograma);
router.delete('/:id', authenticateToken, checkRole('superadmin', 'admin'), studentController.remove);
router.post('/:id/generate-qr', authenticateToken, checkRole('superadmin', 'admin'), studentController.generateStudentQR);
router.post('/:id/resend-qr', authenticateToken, checkRole('superadmin', 'admin'), studentController.resendQR);

module.exports = router;
