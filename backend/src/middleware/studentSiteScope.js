'use strict';
const { In } = require('typeorm');
const { AppDataSource } = require('../database/data-source');
const Student = require('../entities/Student');
const Team = require('../entities/Team');
const SeasonSite = require('../entities/SeasonSite');

async function studentSiteScope(req, res, next) {
  try {
    const scope = req.siteScope;
    if (!scope) return res.status(403).json({ message: 'Selecciona una sede.' });
    const season = req.body?.seasonID ?? req.query.seasonID;
    if (season !== undefined && (!Number.isInteger(Number(season)) || !scope.seasonIDs.includes(Number(season)))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    if (req.method === 'POST' && req.path === '/') {
      if (!season || !await AppDataSource.getRepository(SeasonSite).findOne({ where: { seasonID: Number(season), siteID: scope.selectedSiteID } })) return res.status(400).json({ message: 'La sede no está activa en esta temporada.' });
    }
    const segment = req.path.match(/^\/([^/]+)/)?.[1];
    if (segment && !/^\d+$/.test(segment)) return res.status(404).json({ message: 'Estudiante no encontrado.' });
    const id = segment;
    if (id) {
      const student = await AppDataSource.getRepository(Student).findOne({ where: { ID: Number(id), siteID: In(scope.visibleSiteIDs), seasonID: In(scope.seasonIDs) } });
      if (!student) return res.status(404).json({ message: 'Estudiante no encontrado.' });
      req.scopedStudent = student;
    }
    if (req.body?.teamID) {
      const team = await AppDataSource.getRepository(Team).findOne({ where: { ID: Number(req.body.teamID), siteID: In(scope.visibleSiteIDs), seasonID: In(scope.seasonIDs) } });
      const expectedSite = req.scopedStudent?.siteID ?? scope.selectedSiteID;
      if (!team || team.siteID !== expectedSite || (season && team.seasonID !== Number(season))) return res.status(400).json({ message: 'El equipo debe pertenecer a la misma sede y temporada.' });
    }
    next();
  } catch { res.status(500).json({ message: 'No fue posible verificar el acceso a la estudiante.' }); }
}
module.exports = { studentSiteScope };
