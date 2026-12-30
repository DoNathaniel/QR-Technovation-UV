'use strict';
const { In } = require('typeorm');
const { AppDataSource } = require('../database/data-source');
const Guardian = require('../entities/Guardian');
const SeasonSite = require('../entities/SeasonSite');

async function guardianSiteScope(req, res, next) {
  try {
    const scope = req.siteScope;
    if (!scope) return res.status(403).json({ message: 'Selecciona una sede.' });
    const season = req.body?.seasonID ?? req.query.seasonID;
    if (season !== undefined && (!Number.isInteger(Number(season)) || !scope.seasonIDs.includes(Number(season)))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    if (req.method === 'POST' && req.path === '/') {
      if (!season || !await AppDataSource.getRepository(SeasonSite).findOne({ where: { seasonID: Number(season), siteID: scope.selectedSiteID } })) return res.status(400).json({ message: 'La sede no está activa en esta temporada.' });
    }
    const segment = req.path.match(/^\/([^/]+)/)?.[1];
    if (segment && !/^\d+$/.test(segment)) return res.status(404).json({ message: 'Apoderado no encontrado.' });
    if (segment) {
      const guardian = await AppDataSource.getRepository(Guardian).findOne({ where: { ID: Number(segment), siteID: In(scope.visibleSiteIDs), seasonID: In(scope.seasonIDs) } });
      if (!guardian || (season && guardian.seasonID !== Number(season))) return res.status(404).json({ message: 'Apoderado no encontrado.' });
      req.scopedGuardian = guardian;
    }
    next();
  } catch { res.status(500).json({ message: 'No fue posible verificar el acceso al apoderado.' }); }
}
module.exports = { guardianSiteScope };
