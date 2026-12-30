'use strict';
const { In } = require('typeorm');
const { AppDataSource } = require('../database/data-source');
const Team = require('../entities/Team');
const Run = require('../entities/TeamChecklistRun');

async function checklistSiteScope(req, res, next) {
  try {
    const scope = req.siteScope;
    if (!scope) return res.status(403).json({ message: 'Selecciona una sede.' });
    const season = req.body?.seasonID ?? req.query.seasonID;
    if (season !== undefined && (!Number.isSafeInteger(Number(season)) || !scope.seasonIDs.includes(Number(season)))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    const segment = req.path.match(/^\/([^/]+)/)?.[1];
    if (segment === 'verify-all' || segment === 'runs') {
      if (scope.selectedSiteCode !== 'casa_central' || !scope.hasCrossSiteAccess) return res.status(503).json({ message: 'La revisión masiva por sede aún se está preparando.' });
      const runID = req.path.match(/^\/runs\/(\d+)$/)?.[1];
      if (runID) {
        const run = await AppDataSource.getRepository(Run).findOne({ where: { ID: Number(runID) } });
        if (!run || !scope.seasonIDs.includes(run.seasonID)) return res.status(404).json({ message: 'Ejecución no encontrada.' });
      }
    } else if (segment) {
      if (!/^\d+$/.test(segment)) return res.status(404).json({ message: 'Equipo no encontrado.' });
      const team = await AppDataSource.getRepository(Team).findOne({ where: { ID: Number(segment), siteID: In(scope.visibleSiteIDs), seasonID: In(scope.seasonIDs) } });
      if (!team) return res.status(404).json({ message: 'Equipo no encontrado.' });
    }
    next();
  } catch { res.status(500).json({ message: 'No fue posible verificar el acceso al checklist.' }); }
}
module.exports = { checklistSiteScope };
