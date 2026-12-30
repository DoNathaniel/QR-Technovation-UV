'use strict';
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { AppDataSource } = require('../database/data-source');
const UserSchema = require('../entities/User');
const SeasonSchema = require('../entities/Season');
const UserSiteSchema = require('../entities/UserSite');
const SiteSchema = require('../entities/Site');
const { replaceUserSites } = require('../services/siteAssignmentService');
const { disconnectSiteSessions } = require('../utils/socketAccess');
const {
  normalizeSeasonIds,
  normalizeUserSeasons,
} = require('../utils/seasonAccess');
const { protect, reveal, serializeSensitive } = require('../services/sensitiveDataService');
const { generateMentorQR } = require('../services/qrService');
const { buildMentorQREmail } = require('../services/emailService');
const { enqueueEmail } = require('../services/emailQueueService');

const userRepository = () => AppDataSource.getRepository(UserSchema);
const seasonRepository = () => AppDataSource.getRepository(SeasonSchema);

function serializeUser(user) {
  return serializeSensitive(user, ['email']);
}

function userEmailValues(email) {
  const protectedEmail = protect(email, 'email');
  return { email: null, emailEncrypted: protectedEmail.encrypted, emailHash: protectedEmail.hash };
}

async function getAll(req, res) {
  try {
    const { rol, seasonID } = req.query;
    const findOptions = {
      select: ['ID', 'nombre', 'apellido', 'email', 'emailEncrypted', 'emailHash', 'rol', 'temporadas', 'qrUrl'],
    };

    if (rol) {
      findOptions.where = { rol };
    }

    const users = await userRepository().find(findOptions);
    const normalizedSeasonID = Number(seasonID);

    const seasonLookup = Number.isFinite(normalizedSeasonID)
      ? await seasonRepository().findOne({ where: { ID: normalizedSeasonID } })
      : null;

    const filteredUsers = Number.isFinite(normalizedSeasonID)
      ? users.filter((user) => {
          if (user.rol === 'superadmin') {
            return true;
          }

          const userSeasons = normalizeSeasonIds(user.temporadas);
          if (userSeasons.includes(normalizedSeasonID)) {
            return true;
          }

          return userSeasons.length === 0 && seasonLookup?.activa;
        })
      : users;

    const assignments = await AppDataSource.getRepository(UserSiteSchema).find();
    res.json(filteredUsers.filter(user => assignments.some(item => item.userID === user.ID && req.siteScope.visibleSiteIDs.includes(item.siteID)))
      .filter(user => req.user.rol === 'superadmin' || normalizeSeasonIds(user.temporadas).some(id => req.siteScope.seasonIDs.includes(id)))
      .map((user) => ({ ...normalizeUserSeasons(serializeUser(user)), siteIDs: assignments.filter(item => item.userID === user.ID && req.siteScope.visibleSiteIDs.includes(item.siteID)).map(item => item.siteID) })));
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener usuarios', error: error.message });
  }
}

async function manageableSites(req) {
  const all = await AppDataSource.getRepository(SiteSchema).find({ order: { ID: 'ASC' } });
  return all.filter(site => req.siteScope.visibleSiteIDs.includes(site.ID));
}

async function listManageableSites(req, res) {
  try { res.json(await manageableSites(req)); }
  catch { res.status(500).json({ message: 'No fue posible obtener las sedes.' }); }
}

async function setUserSites(req, res) {
  try {
    const targetID = Number(req.params.id);
    const target = await userRepository().findOne({ where: { ID: targetID } });
    if (!target) return res.status(404).json({ message: 'Usuario no encontrado.' });
    if (req.user.rol !== 'superadmin' && target.rol === 'superadmin') return res.status(403).json({ message: 'No puedes modificar las sedes de un superadministrador.' });
    const allowed = new Set((await manageableSites(req)).map(site => site.ID));
    const existing = await AppDataSource.getRepository(UserSiteSchema).find({ where: { userID: targetID } });
    if (req.user.rol !== 'superadmin' && existing.some(item => !allowed.has(item.siteID))) return res.status(403).json({ message: 'No puedes modificar las sedes de este usuario.' });
    if (!Array.isArray(req.body?.siteIDs) || req.body.siteIDs.some(id => !allowed.has(Number(id)))) return res.status(403).json({ message: 'No tienes permiso para asignar alguna de las sedes seleccionadas.' });
    const siteIDs = await AppDataSource.transaction(manager => replaceUserSites(manager, targetID, req.body.siteIDs));
    await disconnectSiteSessions(req.io, targetID);
    return res.json({ siteIDs });
  } catch (error) {
    if (/seleccionar|no existe/i.test(error.message)) return res.status(400).json({ message: error.message });
    return res.status(500).json({ message: 'No fue posible guardar las sedes.' });
  }
}

async function create(req, res) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.replace('Bearer ', '');
    const decoded = token ? jwt.verify(token, process.env.JWT_SECRET || 'secret_key') : null;
    
    const { password, rol, temporadas, email, siteIDs, ...rest } = req.body;
    
    if (decoded?.rol !== 'superadmin' && rol === 'superadmin') {
      return res.status(403).json({ message: 'No tienes permiso para crear superadmin' });
    }
    
    if (decoded?.rol === 'admin' && rol === 'superadmin') {
      return res.status(403).json({ message: 'No tienes permiso para crear superadmin' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    if (siteIDs !== undefined) {
      const allowed = new Set((await manageableSites(req)).map(site => site.ID));
      if (!Array.isArray(siteIDs) || !siteIDs.length || siteIDs.some(id => !allowed.has(Number(id)))) return res.status(403).json({ message: 'Selecciona sedes que puedas asignar.' });
    }
    const result = await AppDataSource.transaction(async manager => {
      const assignedSites = siteIDs === undefined ? [req.siteScope.selectedSiteID] : siteIDs;
      const repo = manager.getRepository(UserSchema);
      const user = await repo.save(repo.create({
        ...rest,
        ...userEmailValues(email),
        password: hashedPassword,
        rol: rol || 'voluntario',
        temporadas: normalizeSeasonIds(temporadas),
      }));
      await replaceUserSites(manager, user.ID, assignedSites);
      return user;
    });
    delete result.password;
    res.status(201).json(normalizeUserSeasons(serializeUser(result)));
  } catch (error) {
    res.status(500).json({ message: 'Error al crear usuario', error: error.message });
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const user = await userRepository().findOne({ where: { ID: parseInt(id) } });
    if (!user) {
      return res.status(404).json({ message: 'Usuario no encontrado' });
    }
    
    const authHeader = req.headers.authorization;
    const token = authHeader?.replace('Bearer ', '');
    const decoded = token ? jwt.verify(token, process.env.JWT_SECRET || 'secret_key') : null;
    
    const { password, rol, temporadas, email, siteIDs, ...rest } = req.body;
    if (siteIDs !== undefined) {
      if (req.user.rol !== 'superadmin' && user.rol === 'superadmin') return res.status(403).json({ message: 'No puedes modificar las sedes de un superadministrador.' });
      const allowed = new Set((await manageableSites(req)).map(site => site.ID));
      const currentSites = await AppDataSource.getRepository(UserSiteSchema).find({ where: { userID: user.ID } });
      if (!Array.isArray(siteIDs) || !siteIDs.length || siteIDs.some(id => !allowed.has(Number(id))) || currentSites.some(site => !allowed.has(site.siteID))) return res.status(403).json({ message: 'No tienes permiso para modificar estas sedes.' });
    }
    
    if (rol && rol !== user.rol) {
      if (decoded?.rol !== 'superadmin') {
        return res.status(403).json({ message: 'No tienes permiso para cambiar el rol' });
      }
      if (decoded?.rol === 'admin' && rol === 'superadmin') {
        return res.status(403).json({ message: 'No puedes asignar rol superadmin' });
      }
      user.rol = rol;
    }
    
    if (password) {
      user.password = await bcrypt.hash(password, 10);
    }
    if (temporadas !== undefined) {
      user.temporadas = normalizeSeasonIds(temporadas);
    }
    Object.assign(user, rest);
    if (email !== undefined) Object.assign(user, userEmailValues(email));
    const result = await AppDataSource.transaction(async manager => {
      const saved = await manager.getRepository(UserSchema).save(user);
      if (siteIDs !== undefined) await replaceUserSites(manager, saved.ID, siteIDs);
      return saved;
    });
    if (siteIDs !== undefined || temporadas !== undefined || rol !== undefined) await disconnectSiteSessions(req.io, result.ID);
    delete result.password;
    res.json(normalizeUserSeasons(serializeUser(result)));
  } catch (error) {
    res.status(500).json({ message: 'Error al actualizar usuario', error: error.message });
  }
}

async function remove(req, res) {
  try {
    const { id } = req.params;
    const result = await userRepository().delete(parseInt(id));
    res.json({ message: 'Usuario eliminado', result });
  } catch (error) {
    res.status(500).json({ message: 'Error al eliminar usuario', error: error.message });
  }
}

async function getMentorOrRespond(id, res) {
  const user = await userRepository().findOne({ where: { ID: parseInt(id) } });
  if (!user) {
    res.status(404).json({ message: 'Usuario no encontrado' });
    return null;
  }
  if (!['voluntario', 'admin'].includes(user.rol)) {
    res.status(400).json({ message: 'Solo los usuarios con rol Voluntario o Admin pueden tener un QR de mentoría' });
    return null;
  }
  return user;
}

async function mentorAuditSite(req, userID) {
  const assignments = await AppDataSource.getRepository(UserSiteSchema).find({ where: { userID } });
  const visible = assignments.filter(item => req.siteScope.visibleSiteIDs.includes(item.siteID));
  return visible.find(item => item.siteID === req.siteScope.selectedSiteID)?.siteID ?? visible[0]?.siteID ?? null;
}

async function generateMentorQRForUser(req, res) {
  try {
    const user = await getMentorOrRespond(req.params.id, res);
    if (!user) return;
    const siteID = await mentorAuditSite(req, user.ID);

    const force = Boolean(req.body?.force);
    const email = reveal(user, 'email');
    if (!email) {
      return res.status(400).json({ message: 'El mentor no tiene un correo electrónico configurado' });
    }
    if (user.qrUrl && !force) {
      await enqueueEmail({
        recipientEmail: email,
        ...buildMentorQREmail(`${user.nombre} ${user.apellido}`, user.qrUrl),
        category: 'mentor_qr', relatedEntityType: 'User', relatedEntityID: user.ID, siteID,
      });
      return res.json({
        message: 'El mentor ya tiene un QR generado. El correo quedó en cola.',
        qrUrl: user.qrUrl,
        generated: false,
      });
    }

    user.qrUrl = await generateMentorQR(user.ID);
    await userRepository().save(user);
    await enqueueEmail({
      recipientEmail: email,
      ...buildMentorQREmail(`${user.nombre} ${user.apellido}`, user.qrUrl),
      category: 'mentor_qr', relatedEntityType: 'User', relatedEntityID: user.ID, siteID,
    });

    res.json({
      message: force ? 'QR de mentor regenerado y correo en cola.' : 'QR de mentor generado y correo en cola.',
      qrUrl: user.qrUrl,
      generated: true,
    });
  } catch (error) {
    console.error('[QR] Error al generar QR de mentor:', error.message);
    res.status(500).json({ message: 'Error al generar el QR de mentor', error: error.message });
  }
}

async function resendMentorQR(req, res) {
  try {
    const user = await getMentorOrRespond(req.params.id, res);
    if (!user) return;
    const siteID = await mentorAuditSite(req, user.ID);

    if (!user.qrUrl) {
      return res.status(409).json({ message: 'El mentor aún no tiene un QR generado. Usa Generar QR primero.' });
    }
    const email = reveal(user, 'email');
    if (!email) {
      return res.status(400).json({ message: 'El mentor no tiene un correo electrónico configurado' });
    }

    await enqueueEmail({
      recipientEmail: email,
      ...buildMentorQREmail(`${user.nombre} ${user.apellido}`, user.qrUrl),
      category: 'mentor_qr', relatedEntityType: 'User', relatedEntityID: user.ID, siteID,
    });
    res.json({ message: `QR dejado en cola para ${email}` });
  } catch (error) {
    console.error('[QR] Error al reenviar QR de mentor:', error.message);
    res.status(500).json({ message: 'Error al enviar el QR de mentor', error: error.message });
  }
}

async function getOwnQR(req, res) {
  try {
    const user = await userRepository().findOne({ where: { ID: req.user.id } });
    if (!user) return res.status(404).json({ message: 'Usuario no encontrado' });
    if (!['voluntario', 'admin'].includes(user.rol)) {
      return res.status(403).json({ message: 'Tu usuario no tiene un QR de asistencia de equipo' });
    }
    if (!user.qrUrl) {
      return res.status(404).json({ message: 'Aún no tienes un QR generado. Solicítalo a un administrador.' });
    }
    res.json({ qrUrl: user.qrUrl });
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener tu QR', error: error.message });
  }
}

module.exports = { getAll, create, update, remove, generateMentorQRForUser, resendMentorQR, getOwnQR, listManageableSites, setUserSites };
