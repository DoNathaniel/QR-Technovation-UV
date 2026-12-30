'use strict';
const { In } = require('typeorm');
const { AppDataSource } = require('../database/data-source');
const UserSite = require('../entities/UserSite');
const SeasonSite = require('../entities/SeasonSite');

async function mentorAttendanceSiteScope(req, res, next) {
  if (req.path === '/mine/status' || req.path === '/mine/entry') return next();
  try {
    const scope = req.siteScope;
    if (!scope) return res.status(403).json({ message: 'Selecciona una sede.' });
    const season = req.body?.seasonID ?? req.query.seasonID;
    if (season !== undefined && season !== 'global' && (!Number.isSafeInteger(Number(season)) || !scope.seasonIDs.includes(Number(season)))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    if (req.path === '/scan') {
      if (!season || !await AppDataSource.getRepository(SeasonSite).findOne({ where: { seasonID: Number(season), siteID: scope.selectedSiteID } })) return res.status(400).json({ message: 'La sede no está activa en esta temporada.' });
    }
    const assignments = await AppDataSource.getRepository(UserSite).find({ where: { siteID: In(scope.visibleSiteIDs) } });
    scope.visibleUserIDs = [...new Set(assignments.map(item => item.userID))];
    next();
  } catch { res.status(500).json({ message: 'No fue posible verificar la sede para asistencia.' }); }
}
module.exports = { mentorAttendanceSiteScope };
