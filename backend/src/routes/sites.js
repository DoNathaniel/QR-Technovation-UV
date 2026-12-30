'use strict';
const express = require('express');
const { authenticateToken } = require('../middleware');
const { AppDataSource } = require('../database/data-source');
const User = require('../entities/User');
const UserSite = require('../entities/UserSite');
const SeasonSite = require('../entities/SeasonSite');
const { userHasSeasonAccess } = require('../utils/seasonAccess');

const router = express.Router();
router.get('/mine', authenticateToken, async (req, res) => {
  try {
    const seasonID = Number(req.query.seasonID);
    const user = await AppDataSource.getRepository(User).findOne({ where: { ID: req.user.id } });
    if (!Number.isInteger(seasonID) || seasonID <= 0 || !userHasSeasonAccess(user, seasonID)) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    const [assigned, active] = await Promise.all([
      AppDataSource.getRepository(UserSite).find({ where: { userID: user.ID }, relations: ['site'] }),
      AppDataSource.getRepository(SeasonSite).find({ where: { seasonID } }),
    ]);
    const activeIDs = new Set(active.map(item => item.siteID));
    res.json(assigned.map(item => item.site).filter(site => site && activeIDs.has(site.ID)));
  } catch { res.status(500).json({ message: 'No fue posible cargar tus sedes.' }); }
});
module.exports = router;
