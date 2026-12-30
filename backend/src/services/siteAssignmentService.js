'use strict';
const { In } = require('typeorm');
const Site = require('../entities/Site');
const SeasonSite = require('../entities/SeasonSite');
const UserSite = require('../entities/UserSite');
const Team = require('../entities/Team');
const Student = require('../entities/Student');
const Guardian = require('../entities/Guardian');
const MentorAttendance = require('../entities/MentorAttendance');

function normalizeSiteIDs(value) {
  if (!Array.isArray(value) || !value.length || value.some(id => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) {
    throw new Error('Debes seleccionar al menos una sede válida.');
  }
  return [...new Set(value.map(Number))];
}

async function validatedSites(manager, ids) {
  const normalized = normalizeSiteIDs(ids);
  const sites = await manager.getRepository(Site).findBy({ ID: In(normalized) });
  if (sites.length !== normalized.length) throw new Error('Una sede seleccionada no existe.');
  return normalized;
}

async function replaceUserSites(manager, userID, ids) {
  const siteIDs = await validatedSites(manager, ids);
  const repo = manager.getRepository(UserSite);
  await repo.delete({ userID });
  await repo.save(siteIDs.map(siteID => ({ userID, siteID })));
  return siteIDs;
}

async function replaceSeasonSites(manager, seasonID, ids) {
  const siteIDs = await validatedSites(manager, ids);
  const repo = manager.getRepository(SeasonSite);
  const current = await repo.find({ where: { seasonID } });
  const removed = current.map(item => item.siteID).filter(id => !siteIDs.includes(id));
  if (removed.length) {
    for (const schema of [Team, Student, Guardian, MentorAttendance]) {
      if (await manager.getRepository(schema).count({ where: { seasonID, siteID: In(removed) } })) {
        throw new Error('No se puede desactivar una sede que tiene equipos, estudiantes, apoderados o asistencias en esta temporada.');
      }
    }
  }
  await repo.delete({ seasonID });
  await repo.save(siteIDs.map(siteID => ({ seasonID, siteID })));
  return siteIDs;
}

module.exports = { normalizeSiteIDs, replaceUserSites, replaceSeasonSites };
