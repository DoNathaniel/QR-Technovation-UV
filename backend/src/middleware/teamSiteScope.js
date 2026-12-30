'use strict';
const { In } = require('typeorm');
const { AppDataSource } = require('../database/data-source');
const Team = require('../entities/Team');
const Student = require('../entities/Student');
const UserSite = require('../entities/UserSite');
const SeasonSite = require('../entities/SeasonSite');

async function teamSiteScope(req, res, next) {
  try {
    const scope = req.siteScope;
    if (!scope) return res.status(403).json({ message: 'Selecciona una sede.' });
    const season = req.body?.seasonID ?? req.query.seasonID;
    if (season !== undefined && (!Number.isInteger(Number(season)) || !scope.seasonIDs.includes(Number(season)))) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    if (req.method === 'POST' && req.path === '/') {
      if (!season || !await AppDataSource.getRepository(SeasonSite).findOne({ where: { seasonID: Number(season), siteID: scope.selectedSiteID } })) return res.status(400).json({ message: 'La sede no está activa en esta temporada.' });
    }
    const segment = req.path.match(/^\/([^/]+)/)?.[1];
    const special = ['assign-student', 'remove-student', 'assign-mentor', 'remove-mentor', 'students', 'mentors'];
    if (segment && !special.includes(segment) && !/^\d+$/.test(segment)) return res.status(404).json({ message: 'Equipo no encontrado.' });
    if (req.method === 'POST' && ['assign-student', 'remove-student', 'assign-mentor', 'remove-mentor'].includes(segment)) {
      const required = ['seasonID', segment.includes('student') ? 'studentID' : 'mentorID'];
      if (segment !== 'remove-student') required.push('teamID');
      if (required.some(key => !Number.isSafeInteger(Number(req.body?.[key])) || Number(req.body[key]) <= 0)) return res.status(400).json({ message: 'Faltan datos de la asignación.' });
    }
    const teamID = /^\d+$/.test(segment || '') ? Number(segment) : Number(req.body?.teamID);
    let team = null;
    if (teamID) {
      team = await AppDataSource.getRepository(Team).findOne({ where: { ID: teamID, siteID: In(scope.visibleSiteIDs), seasonID: In(scope.seasonIDs) } });
      if (!team || (season && team.seasonID !== Number(season))) return res.status(404).json({ message: 'Equipo no encontrado.' });
    }
    if (req.body?.studentID) {
      const student = await AppDataSource.getRepository(Student).findOne({ where: { ID: Number(req.body.studentID), siteID: In(scope.visibleSiteIDs), seasonID: In(scope.seasonIDs) } });
      if (!student || (season && student.seasonID !== Number(season)) || (team && (student.siteID !== team.siteID || student.seasonID !== team.seasonID))) return res.status(404).json({ message: 'Estudiante no encontrada en esta sede y temporada.' });
    }
    if (req.body?.mentorID && team) {
      if (!await AppDataSource.getRepository(UserSite).findOne({ where: { userID: Number(req.body.mentorID), siteID: team.siteID } })) return res.status(400).json({ message: 'El mentor no está asignado a la sede del equipo.' });
    }
    next();
  } catch { res.status(500).json({ message: 'No fue posible verificar el acceso al equipo.' }); }
}
module.exports = { teamSiteScope };
