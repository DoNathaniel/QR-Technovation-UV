'use strict';
const { In } = require('typeorm');
const { AppDataSource } = require('../database/data-source');
const Student = require('../entities/Student');

async function attendanceSiteScope(req, res, next) {
  try {
    const scope = req.siteScope;
    if (!scope) return res.status(403).json({ message: 'Selecciona una sede.' });
    const seasonPath = req.path.match(/^\/season\/(\d+)$/)?.[1];
    if (req.path.startsWith('/season/') && !seasonPath) return res.status(400).json({ message: 'Temporada no válida.' });
    const seasonID = seasonPath ?? req.query.seasonID;
    if (seasonID !== undefined && (!Number.isSafeInteger(Number(seasonID)) || !scope.seasonIDs.includes(Number(seasonID)))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    const studentPath = req.path.match(/^\/student\/([^/]+)$/)?.[1];
    const studentID = studentPath ?? req.body?.studentID;
    if (studentID !== undefined) {
      if (!/^\d+$/.test(String(studentID)) || Number(studentID) <= 0) return res.status(400).json({ message: 'Estudiante no válida.' });
      const student = await AppDataSource.getRepository(Student).findOne({ where: { ID: Number(studentID), siteID: In(scope.visibleSiteIDs), seasonID: In(scope.seasonIDs) } });
      if (!student || (seasonID !== undefined && student.seasonID !== Number(seasonID))) return res.status(404).json({ message: 'Estudiante no encontrada en esta sede y temporada.' });
    }
    next();
  } catch { res.status(500).json({ message: 'No fue posible verificar el acceso a la asistencia.' }); }
}
module.exports = { attendanceSiteScope };
