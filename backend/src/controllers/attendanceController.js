'use strict';
const { AppDataSource } = require('../database/data-source');
const AttendanceSchema = require('../entities/Attendance');
const SeasonDateSchema = require('../entities/SeasonDate');
const StudentSchema = require('../entities/Student');
const GuardianSchema = require('../entities/Guardian');
const { serializeSensitive, reveal, revealGuardianData } = require('../services/sensitiveDataService');
const { buildStudentAttendanceEmail } = require('../services/emailService');
const { enqueueEmail, recordSkippedEmail, uniqueEmails } = require('../services/emailQueueService');
const { createUnsubscribeToken, buildUnsubscribeUrl, isUnsubscribed } = require('../services/notificationPreferenceService');
const { emitAttendance } = require('../utils/socketAccess');
const { In } = require('typeorm');

const attendanceRepository = () => AppDataSource.getRepository(AttendanceSchema);
const seasonDateRepository = () => AppDataSource.getRepository(SeasonDateSchema);
const studentRepository = () => AppDataSource.getRepository(StudentSchema);
const guardianRepository = () => AppDataSource.getRepository(GuardianSchema);

function serializeStudent(student) {
  const result = serializeSensitive(student, ['email', 'rut']);
  result.datosApoderado = revealGuardianData(result.datosApoderado);
  return result;
}

function serializeAttendance(attendance) {
  return { ...attendance, student: attendance.student ? serializeStudent(attendance.student) : attendance.student };
}

async function queueStudentAttendanceNotifications({ student, attendance, fecha }) {
  let guardianEmail = null;
  if (student.guardianID) {
    const guardian = await guardianRepository().findOne({ where: { ID: student.guardianID } });
    guardianEmail = guardian ? reveal(guardian, 'email') : null;
  }
  guardianEmail ||= revealGuardianData(student.datosApoderado)?.email || null;

  const recipients = uniqueEmails(reveal(student, 'email'), guardianEmail);
  const results = await Promise.allSettled(recipients.map(async (recipientEmail) => {
    const unsubscribeUrl = buildUnsubscribeUrl(createUnsubscribeToken({ email: recipientEmail }));
    const message = buildStudentAttendanceEmail(
      `${student.nombres} ${student.apellidos}`,
      attendance.tipo,
      fecha,
      attendance.hora,
      unsubscribeUrl,
    );
    const auditData = {
      recipientEmail,
      ...message,
      category: 'student_attendance',
      relatedEntityType: 'Attendance',
      relatedEntityID: attendance.ID,
      studentID: student.ID,
      siteID: student.siteID,
    };
    if (await isUnsubscribed(recipientEmail)) {
      await recordSkippedEmail(auditData);
      return 'skipped';
    }
    await enqueueEmail(auditData);
    return 'queued';
  }));
  const failures = results.filter(({ status }) => status === 'rejected');
  for (const failure of failures) {
    console.error(`[Asistencia] No se pudo preparar correo de asistencia de estudiante ${student.ID}:`, failure.reason?.message);
  }
  return {
    queued: results.filter(({ status, value }) => status === 'fulfilled' && value === 'queued').length,
    skipped: results.filter(({ status, value }) => status === 'fulfilled' && value === 'skipped').length,
    failed: failures.length,
  };
}

async function register(req, res) {
  try {
    const { studentID, fecha } = req.body;
    const userID = req.user.id;
    const targetDate = fecha || new Date().toISOString().split('T')[0];

    // Load student to get seasonID for the socket room
    const student = await studentRepository().findOne({ where: { ID: studentID } });
    if (!student) {
      return res.status(404).json({ message: 'Estudiante no encontrada' });
    }

    let seasonDate = await seasonDateRepository().findOne({ 
      where: { fecha: targetDate, seasonID: student.seasonID }
    });

    if (!seasonDate) {
      seasonDate = seasonDateRepository().create({ fecha: targetDate, seasonID: student.seasonID });
      seasonDate = await seasonDateRepository().save(seasonDate);
    }

    const lastAttendance = await attendanceRepository().findOne({
      where: { studentID, seasonDateID: seasonDate.ID },
      order: { createdAt: 'DESC' }
    });

    const tipo = lastAttendance && lastAttendance.tipo === 'entrada' ? 'salida' : 'entrada';
    const hora = new Date().toTimeString().split(' ')[0];

    const attendance = attendanceRepository().create({
      tipo,
      hora,
      studentID,
      seasonDateID: seasonDate.ID,
      userID
    });

    const result = await attendanceRepository().save(attendance);

    let notifications = { queued: 0, skipped: 0, failed: 0 };
    if (tipo === 'entrada' || tipo === 'salida') {
      try {
        notifications = await queueStudentAttendanceNotifications({ student, attendance: result, fecha: seasonDate.fecha });
      } catch (notificationError) {
        console.error(`[Asistencia] No se pudieron preparar correos de asistencia para estudiante ${student.ID}:`, notificationError.message);
        notifications = { queued: 0, skipped: 0, failed: 1 };
      }
    }

    // Attach student data + retiredApoderado flag for the socket event and response
    result.student = serializeStudent(student);
    result.retiradoApoderado = student.retiradoApoderado;

    // T20-7: Get sisters (other students with same guardian in same season)
    let sisters = [];
    if (student.guardianID) {
      const allSisters = await studentRepository().find({
        where: {
          guardianID: student.guardianID,
          seasonID: student.seasonID,
          siteID: student.siteID,
        },
      });
      sisters = allSisters
        .filter(s => s.ID !== student.ID)
        .map(s => ({ ID: s.ID, nombres: s.nombres, apellidos: s.apellidos }));
    }
    result.sisters = sisters;
    result.notificationsQueued = notifications.queued;
    result.notificationsSkipped = notifications.skipped;

    // Emit real-time event to all clients in the season room
    if (req.io) {
      result.fecha = seasonDate.fecha;
      emitAttendance(req.io, student, result);
    }

    res.status(201).json(serializeAttendance(result));
  } catch (error) {
    res.status(500).json({ message: 'Error al registrar asistencia', error: error.message });
  }
}

async function getByDate(req, res) {
  try {
    const { date } = req.params;
    const seasons = req.query.seasonID ? [Number(req.query.seasonID)] : req.siteScope.seasonIDs;
    const seasonDates = await seasonDateRepository().find({ where: { fecha: date, seasonID: In(seasons) } });
    
    if (!seasonDates.length) {
      return res.json([]);
    }

    const attendances = await attendanceRepository().find({
      where: { seasonDateID: In(seasonDates.map(item => item.ID)), student: { siteID: In(req.siteScope.visibleSiteIDs) } },
      relations: ['student']
    });
    res.json(attendances.map(serializeAttendance));
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener asistencia', error: error.message });
  }
}

async function getByStudent(req, res) {
  try {
    const { studentID } = req.params;
    const attendances = await attendanceRepository().find({
      where: { studentID: parseInt(studentID) },
      order: { createdAt: 'DESC' }
    });
    res.json(attendances);
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener historial', error: error.message });
  }
}

async function getStats(req, res) {
  try {
    const { seasonID } = req.query;
    const today = new Date().toISOString().split('T')[0];
    
    const totalEstudiantes = await studentRepository().count({
      where: { seasonID: parseInt(seasonID), siteID: In(req.siteScope.visibleSiteIDs), retiradoPrograma: false }
    });

    const seasonDate = await seasonDateRepository().findOne({ 
      where: { fecha: today, seasonID: parseInt(seasonID) } 
    });

    if (!seasonDate) {
      return res.json({
        totalEstudiantes,
        presentesHoy: 0,
        entradasHoy: 0,
        salidasHoy: 0
      });
    }

    const allAttendances = await attendanceRepository().find({
      where: { seasonDateID: seasonDate.ID, student: { siteID: In(req.siteScope.visibleSiteIDs) } },
      relations: ['student']
    });

    const estudiantesPresentes = new Set();
    let entradasHoy = 0;
    let salidasHoy = 0;

    allAttendances.forEach(att => {
      if (att.student?.retiradoPrograma) {
        return;
      }
      if (att.tipo === 'entrada') {
        entradasHoy++;
        estudiantesPresentes.add(att.studentID);
      } else {
        salidasHoy++;
        if (estudiantesPresentes.has(att.studentID)) {
          estudiantesPresentes.delete(att.studentID);
        }
      }
    });

    res.json({
      totalEstudiantes,
      presentesHoy: estudiantesPresentes.size,
      entradasHoy,
      salidasHoy
    });
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener estadísticas', error: error.message });
  }
}

async function getBySeason(req, res) {
  try {
    const { seasonID } = req.params;
    
    const seasonDates = await seasonDateRepository().find({
      where: { seasonID: parseInt(seasonID) },
      order: { fecha: 'ASC' }
    });

    const attendances = await attendanceRepository().find({
      where: { seasonDateID: In(seasonDates.map(item => item.ID)), student: { siteID: In(req.siteScope.visibleSiteIDs) } },
      relations: ['student'],
    });

    const filtered = attendances.filter(att => {
      const sd = seasonDates.find(sd => sd.ID === att.seasonDateID);
      return sd !== undefined;
    });

    const result = filtered.map(att => ({
      studentID: att.studentID,
      fecha: seasonDates.find(sd => sd.ID === att.seasonDateID)?.fecha,
      tipo: att.tipo,
      justificacion: att.justificacion
    }));

    res.json(result);
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener asistencia por temporada', error: error.message });
  }
}

async function justificar(req, res) {
  try {
    const { studentID, fecha, justificacion } = req.body;
    const userID = req.user?.id || 1;
    const { seasonID } = req.query;
    
    console.log('[justificar] Body:', req.body, 'Query:', req.query, 'User:', req.user, 'userID:', userID);
    
    if (!studentID || !fecha || !justificacion) {
      return res.status(400).json({ message: 'Faltan datos requeridos: studentID, fecha, justificacion' });
    }

    if (!seasonID) {
      return res.status(400).json({ message: 'Falta seasonID en query' });
    }

    const seasonDate = await seasonDateRepository().findOne({
      where: { fecha, seasonID: parseInt(seasonID) }
    });

    if (!seasonDate) {
      return res.status(404).json({ message: 'Fecha no encontrada en la temporada' });
    }

    let attendance = await attendanceRepository().findOne({
      where: { studentID: parseInt(studentID), seasonDateID: seasonDate.ID }
    });

    if (!attendance) {
      attendance = attendanceRepository().create({
        tipo: 'justificado',
        studentID: parseInt(studentID),
        seasonDateID: seasonDate.ID,
        userID: userID,
        hora: '09:00:00',
        justificacion
      });
    } else {
      attendance.justificacion = justificacion;
      attendance.tipo = 'justificado';
    }

    await attendanceRepository().save(attendance);

    if (req.io) {
      const student = await studentRepository().findOne({ where: { ID: parseInt(studentID) } });
      if (student) {
        emitAttendance(req.io, student, {
          ID: attendance.ID,
          tipo: 'justificado',
          hora: attendance.hora,
          studentID: attendance.studentID,
          seasonDateID: attendance.seasonDateID,
          justificacion: attendance.justificacion,
          fecha,
          student: serializeStudent(student)
        });
      }
    }

    res.json({ message: 'Justificación guardada', justificacion });
  } catch (error) {
    console.error('[justificar] Error:', error);
    res.status(500).json({ message: 'Error al justificar', error: error.message });
  }
}

async function manualEntrada(req, res) {
  try {
    const { studentID, fecha } = req.body;
    const userID = req.user?.id || 1;

    if (!studentID || !fecha) {
      return res.status(400).json({ message: 'Faltan datos requeridos: studentID, fecha' });
    }

    const student = await studentRepository().findOne({ where: { ID: studentID } });
    if (!student) {
      return res.status(404).json({ message: 'Estudiante no encontrada' });
    }

    let seasonDate = await seasonDateRepository().findOne({ where: { fecha, seasonID: student.seasonID } });
    if (!seasonDate) {
      return res.status(404).json({ message: 'Fecha no encontrada en la temporada' });
    }

    const existing = await attendanceRepository().findOne({
      where: { studentID, seasonDateID: seasonDate.ID, tipo: 'entrada' }
    });

    if (existing) {
      return res.status(400).json({ message: 'Ya existe una entrada para esta fecha' });
    }

    const attendance = attendanceRepository().create({
      tipo: 'entrada',
      hora: new Date().toTimeString().split(' ')[0],
      studentID,
      seasonDateID: seasonDate.ID,
      userID
    });

    const result = await attendanceRepository().save(attendance);
    result.student = serializeStudent(student);
    result.retiradoApoderado = student.retiradoApoderado;

    if (req.io) {
      result.fecha = seasonDate.fecha;
      emitAttendance(req.io, student, result);
    }

    res.status(201).json(serializeAttendance(result));
  } catch (error) {
    res.status(500).json({ message: 'Error al registrar entrada manual', error: error.message });
  }
}

async function manualSalida(req, res) {
  try {
    const { studentID, fecha } = req.body;
    const userID = req.user?.id || 1;

    if (!studentID || !fecha) {
      return res.status(400).json({ message: 'Faltan datos requeridos: studentID, fecha' });
    }

    const student = await studentRepository().findOne({ where: { ID: studentID } });
    if (!student) {
      return res.status(404).json({ message: 'Estudiante no encontrada' });
    }

    const seasonDate = await seasonDateRepository().findOne({ where: { fecha, seasonID: student.seasonID } });
    if (!seasonDate) {
      return res.status(404).json({ message: 'Fecha no encontrada en la temporada' });
    }

    const entradaExists = await attendanceRepository().findOne({
      where: { studentID, seasonDateID: seasonDate.ID, tipo: 'entrada' }
    });

    if (!entradaExists) {
      return res.status(400).json({ message: 'No existe entrada para esta fecha' });
    }

    const existingSalida = await attendanceRepository().findOne({
      where: { studentID, seasonDateID: seasonDate.ID, tipo: 'salida' }
    });

    if (existingSalida) {
      return res.status(400).json({ message: 'Ya existe una salida para esta fecha' });
    }

    const attendance = attendanceRepository().create({
      tipo: 'salida',
      hora: new Date().toTimeString().split(' ')[0],
      studentID,
      seasonDateID: seasonDate.ID,
      userID
    });

    const result = await attendanceRepository().save(attendance);
    result.student = serializeStudent(student);
    result.retiradoApoderado = student.retiradoApoderado;

    if (req.io) {
      result.fecha = seasonDate.fecha;
      emitAttendance(req.io, student, result);
    }

    res.status(201).json(serializeAttendance(result));
  } catch (error) {
    res.status(500).json({ message: 'Error al registrar salida manual', error: error.message });
  }
}

module.exports = { register, getByDate, getByStudent, getStats, getBySeason, justificar, manualEntrada, manualSalida };
