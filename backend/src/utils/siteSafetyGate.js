'use strict';
const jwt = require('jsonwebtoken');
const UserSite = require('../entities/UserSite');
const Site = require('../entities/Site');
const User = require('../entities/User');
const Season = require('../entities/Season');
const SeasonSite = require('../entities/SeasonSite');
const { normalizeSeasonIds } = require('./seasonAccess');
const { visibleSiteCodes } = require('./siteAccess');

// Temporary fail-closed boundary while legacy endpoints are converted to
// site-scoped queries. Self check-in has its own per-site authorization.
function createSiteSafetyGate(dataSource) {
  return async (req, res, next) => {
    if ((req.method === 'GET' && ['/sites/mine', '/seasons', '/users/me/qr', '/mentor-attendance/mine/status'].includes(req.path)) || (req.method === 'POST' && req.path === '/mentor-attendance/mine/entry')) return next();
    const authorization = req.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
    if (!token) return next();
    let user;
    try { user = jwt.verify(token, process.env.JWT_SECRET || 'secret_key'); } catch { return next(); }
    try {
      const assigned = await dataSource.getRepository(UserSite).find({ where: { userID: user.id }, relations: ['site'] });
      const requested = req.headers['x-site-id'];
      const selected = requested ? assigned.find(item => item.siteID === Number(requested)) : assigned[0];
      if (!selected?.site) return res.status(403).json({ message: 'La sede seleccionada no está asignada a tu cuenta.' });
      const currentUser = await dataSource.getRepository(User).findOne({ where: { ID: user.id } });
      if (!currentUser) return res.status(401).json({ message: 'Usuario no encontrado.' });
      req.authenticatedUser = { id: currentUser.ID, rol: currentUser.rol, temporadas: normalizeSeasonIds(currentUser.temporadas) };
      const codes = visibleSiteCodes(assigned.map(item => item.site).filter(Boolean), selected.siteID, currentUser.rol);
      const seasonRead = req.method === 'GET' && /^\/seasons\/[^/]+\/(?:dates|learning-path)$/.test(req.path);
      const scopedRoute = /^\/(?:students|teams|guardians|attendance|users|mentor-attendance|checklists|bulk-qr)(?:\/|$)/.test(req.path) || /^\/admin\/(?:student-import|mail-audit)(?:\/|$)/.test(req.path) || seasonRead;
      if (selected.site.code !== 'casa_central' && !scopedRoute) return res.status(503).json({ message: 'El acceso a los datos de esta sede aún se está preparando.' });
      if (/^\/admin\/sensitive-data(?:\/|$)/.test(req.path) && codes.length !== 2) return res.status(403).json({ message: 'Esta operación global requiere acceso a ambas sedes.' });
      if (scopedRoute) {
        const sites = await dataSource.getRepository(Site).find();
        const assignedSeasonIDs = currentUser.rol === 'superadmin'
          ? (await dataSource.getRepository(Season).find({ select: ['ID'] })).map(season => season.ID)
          : normalizeSeasonIds(currentUser.temporadas);
        const active = await dataSource.getRepository(SeasonSite).find({ where: { siteID: selected.siteID } });
        const activeIDs = new Set(active.map(item => item.seasonID));
        const seasonIDs = assignedSeasonIDs.filter(id => activeIDs.has(id));
        req.siteScope = { selectedSiteID: selected.siteID, selectedSiteCode: selected.site.code, visibleSiteIDs: sites.filter(site => codes.includes(site.code)).map(site => site.ID), seasonIDs, hasCrossSiteAccess: codes.length === 2 };
        if (seasonRead && (!/^\d+$/.test(req.path.split('/')[2]) || !seasonIDs.includes(Number(req.path.split('/')[2])))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
      }
      return next();
    } catch { return res.status(503).json({ message: 'No fue posible verificar tu sede.' }); }
  };
}

module.exports = { createSiteSafetyGate };
