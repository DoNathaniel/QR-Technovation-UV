'use strict';
const jwt = require('jsonwebtoken');
const User = require('../entities/User');
const UserSite = require('../entities/UserSite');
const SeasonSite = require('../entities/SeasonSite');
const { userHasSeasonAccess } = require('./seasonAccess');
const { visibleSiteCodes } = require('./siteAccess');

function installSocketAccess(io, dataSource) {
  io.use((socket, next) => {
    try {
      const payload = jwt.verify(socket.handshake.auth?.token || '', process.env.JWT_SECRET || 'secret_key');
      socket.data.userID = payload.id;
      next();
    } catch { next(new Error('No autenticado')); }
  });
  io.on('connection', socket => {
    socket.on('join-season', async (value, respond) => {
      try {
        for (const room of socket.rooms) if (room.startsWith('season:')) await socket.leave(room);
        const seasonID = Number(typeof value === 'object' ? value.seasonID : value);
        const requestedSite = typeof value === 'object' ? value.siteID : null;
        const user = await dataSource.getRepository(User).findOne({ where: { ID: socket.data.userID } });
        if (!Number.isInteger(seasonID) || seasonID <= 0 || !userHasSeasonAccess(user, seasonID)) throw new Error('Sin acceso');
        const assignments = await dataSource.getRepository(UserSite).find({ where: { userID: user.ID }, relations: ['site'] });
        const sites = assignments.map(item => item.site).filter(Boolean);
        const selectedSite = requestedSite == null ? sites[0] : sites.find(site => site.ID === Number(requestedSite));
        const visibleCodes = visibleSiteCodes(sites, selectedSite?.ID, user.rol);
        if (!visibleCodes.length) throw new Error('Sin acceso');
        const active = await dataSource.getRepository(SeasonSite).find({ where: { seasonID }, relations: ['site'] });
        if (!active.some(item => item.siteID === selectedSite.ID)) throw new Error('Sede inactiva');
        for (const entry of active) if (visibleCodes.includes(entry.site?.code)) await socket.join(`season:${seasonID}:site:${entry.siteID}`);
        if (typeof respond === 'function') respond({ ok: true });
      } catch {
        if (typeof respond === 'function') respond({ ok: false });
      }
    });
  });
}

function emitAttendance(io, student, payload) {
  if (student.siteID) io.to(`season:${student.seasonID}:site:${student.siteID}`).emit('attendance-registered', payload);
}

async function disconnectSiteSessions(io, userID = null) {
  if (!io) return;
  try {
    const sockets = await io.fetchSockets();
    for (const socket of sockets) if (userID === null || Number(socket.data.userID) === Number(userID)) socket.disconnect(true);
  } catch {
    io.disconnectSockets(true);
  }
}

module.exports = { installSocketAccess, emitAttendance, disconnectSiteSessions };
