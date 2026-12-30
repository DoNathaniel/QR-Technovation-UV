'use strict';
const { AppDataSource } = require('../database/data-source');
const User = require('../entities/User');
const UserSite = require('../entities/UserSite');
const { normalizeSeasonIds } = require('../utils/seasonAccess');

async function userSiteScope(req, res, next) {
  if (req.path === '/me/qr') return next();
  try {
    const scope = req.siteScope;
    if (!scope) return res.status(403).json({ message: 'Selecciona una sede.' });
    const season = req.query.seasonID;
    if (season !== undefined && (!Number.isSafeInteger(Number(season)) || !scope.seasonIDs.includes(Number(season)))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    if (req.body?.temporadas !== undefined && req.user.rol !== 'superadmin') {
      const seasons = normalizeSeasonIds(req.body.temporadas);
      if (seasons.some(id => !scope.seasonIDs.includes(id))) return res.status(403).json({ message: 'No puedes asignar una temporada a la que no tienes acceso.' });
    }
    const segment = req.path.match(/^\/([^/]+)/)?.[1];
    if (segment && segment !== 'sites' && !/^\d+$/.test(segment)) return res.status(404).json({ message: 'Usuario no encontrado.' });
    if (segment && /^\d+$/.test(segment)) {
      const target = await AppDataSource.getRepository(User).findOne({ where: { ID: Number(segment) } });
      const assignments = await AppDataSource.getRepository(UserSite).find({ where: { userID: Number(segment) } });
      if (!target || !assignments.some(item => scope.visibleSiteIDs.includes(item.siteID))) return res.status(404).json({ message: 'Usuario no encontrado.' });
      if (req.method !== 'GET' && assignments.some(item => !scope.visibleSiteIDs.includes(item.siteID))) return res.status(403).json({ message: 'No puedes modificar un usuario asignado a otra sede.' });
      if (req.user.rol !== 'superadmin' && target.rol === 'superadmin') return res.status(403).json({ message: 'No tienes permiso para modificar un superadministrador.' });
      if (req.user.rol !== 'superadmin' && normalizeSeasonIds(target.temporadas).some(id => !scope.seasonIDs.includes(id))) return res.status(403).json({ message: 'No tienes permiso para modificar este usuario.' });
    }
    next();
  } catch { res.status(500).json({ message: 'No fue posible verificar el acceso al usuario.' }); }
}
module.exports = { userSiteScope };
