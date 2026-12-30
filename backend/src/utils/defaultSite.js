'use strict';
const Site = require('../entities/Site');
const SeasonSite = require('../entities/SeasonSite');

async function defaultSiteForSeason(manager, seasonID) {
  const site = await manager.getRepository(Site).findOne({ where: { code: 'casa_central' } });
  if (!site) throw new Error('La sede Casa Central no está configurada; aplica la migración de sedes.');
  if (seasonID != null && !await manager.getRepository(SeasonSite).findOne({ where: { seasonID: Number(seasonID), siteID: site.ID } })) {
    throw new Error('Casa Central no está activa en esta temporada.');
  }
  return site.ID;
}

module.exports = { defaultSiteForSeason };
