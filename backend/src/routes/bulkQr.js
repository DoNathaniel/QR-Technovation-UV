'use strict';
const express = require('express');
const { authenticateToken, checkRole } = require('../middleware');
const { AppDataSource } = require('../database/data-source');
const Run = require('../entities/BulkQrRun');
const service = require('../services/bulkQrService');

const router = express.Router();
router.use(authenticateToken, checkRole('admin', 'superadmin'));

router.post('/preview', async (req, res) => {
  try {
    const result = await service.prepare(req.siteScope, req.body || {});
    res.json({ students: result.students, eligibleStudents: result.eligibleStudents, recipients: result.recipients, skippedStudents: result.skippedStudents, missingQR: result.missingQR, fingerprint: service.fingerprint(result) });
  } catch (error) { res.status(400).json({ message: error.message }); }
});

router.post('/', async (req, res) => {
  try {
    const prepared = await service.prepare(req.siteScope, req.body || {});
    if (service.fingerprint(prepared) !== req.body?.fingerprint) return res.status(409).json({ message: 'Los datos cambiaron. Vuelve a revisar la cantidad de destinatarios.' });
    if (!prepared.recipients) return res.status(400).json({ message: 'No hay destinatarios disponibles para este envío.' });
    const run = await service.createRun(req.user.id, req.body.requestID, prepared);
    if (!service.allowedRun(run, req.user.id, req.siteScope)) return res.status(403).json({ message: 'No tienes acceso a este envío.' });
    res.status(202).json({ ID: run.ID });
  } catch (error) { res.status(400).json({ message: error.message || 'No fue posible iniciar el envío.' }); }
});

router.get('/latest', async (req, res) => {
  try {
    const seasonID = Number(req.query.seasonID);
    if (!req.siteScope?.seasonIDs.includes(seasonID)) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    const runs = await AppDataSource.getRepository(Run).find({ where: { createdByUserID: req.user.id, seasonID }, order: { ID: 'DESC' }, take: 20 });
    const run = runs.find(item => service.allowedRun(item, req.user.id, req.siteScope));
    res.json(run ? await service.getRun(run.ID, req.user.id, req.siteScope) : null);
  } catch { res.status(500).json({ message: 'No fue posible consultar el envío.' }); }
});

router.get('/:id', async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ message: 'Envío no encontrado.' });
    const run = await service.getRun(req.params.id, req.user.id, req.siteScope);
    if (!run) return res.status(404).json({ message: 'Envío no encontrado.' });
    res.json(run);
  } catch { res.status(500).json({ message: 'No fue posible consultar el envío.' }); }
});
module.exports = router;
