'use strict';
const { AppDataSource } = require('../database/data-source');
const SeasonSchema = require('../entities/Season');
const SeasonSiteSchema = require('../entities/SeasonSite');
const { defaultSiteForSeason } = require('../utils/defaultSite');
const { replaceSeasonSites } = require('../services/siteAssignmentService');
const { disconnectSiteSessions } = require('../utils/socketAccess');
const { userHasSeasonAccess } = require('../utils/seasonAccess');
const { normalizeSeasonIds } = require('../utils/seasonAccess');
const { isCompatibleLearningPath } = require('../utils/learningPathCatalog');

const seasonRepository = () => AppDataSource.getRepository(SeasonSchema);

async function getAll(req, res) {
  try {
    const assignedSeasonIds = normalizeSeasonIds(req.user?.temporadas);
    const seasons = req.user?.rol === 'superadmin'
      ? await seasonRepository().find()
      : assignedSeasonIds.length > 0 ? await seasonRepository().findByIds(assignedSeasonIds) : [];
    const assignments = await AppDataSource.getRepository(SeasonSiteSchema).find();
    res.json(seasons.map(season => ({ ...season, siteIDs: assignments.filter(item => item.seasonID === season.ID).map(item => item.siteID) })));
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener temporadas', error: error.message });
  }
}

async function getById(req, res) {
  try {
    const { id } = req.params;
    if (!userHasSeasonAccess(req.user, id)) return res.status(403).json({ message: 'Sin acceso a esta temporada.' });
    const season = await seasonRepository().findOne({ where: { ID: parseInt(id) } });
    if (!season) {
      return res.status(404).json({ message: 'Temporada no encontrada' });
    }
    res.json(season);
  } catch (error) {
    res.status(500).json({ message: 'Error al obtener temporada', error: error.message });
  }
}

async function create(req, res) {
  try {
    const { siteIDs, ...data } = req.body;
    if (data.learningPathFile && !isCompatibleLearningPath(data.learningPathFile)) {
      return res.status(400).json({ message: 'La ruta de aprendizaje seleccionada no está disponible o no es compatible.' });
    }
    const result = await AppDataSource.transaction(async manager => {
      const selected = siteIDs === undefined ? [await defaultSiteForSeason(manager)] : siteIDs;
      const repo = manager.getRepository(SeasonSchema);
      const season = await repo.save(repo.create(data));
      await replaceSeasonSites(manager, season.ID, selected);
      return season;
    });
    res.status(201).json(result);
  } catch (error) {
    res.status(500).json({ message: 'Error al crear temporada', error: error.message });
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const season = await seasonRepository().findOne({ where: { ID: parseInt(id) } });
    if (!season) {
      return res.status(404).json({ message: 'Temporada no encontrada' });
    }
    const { siteIDs, ...data } = req.body;
    if (Object.hasOwn(data, 'learningPathFile') && data.learningPathFile && !isCompatibleLearningPath(data.learningPathFile)) {
      return res.status(400).json({ message: 'La ruta de aprendizaje seleccionada no está disponible o no es compatible.' });
    }
    Object.assign(season, data);
    const result = await AppDataSource.transaction(async manager => {
      const saved = await manager.getRepository(SeasonSchema).save(season);
      if (siteIDs !== undefined) await replaceSeasonSites(manager, saved.ID, siteIDs);
      return saved;
    });
    if (siteIDs !== undefined) await disconnectSiteSessions(req.io);
    res.json(result);
  } catch (error) {
    res.status(400).json({ message: error.message || 'Error al actualizar temporada' });
  }
}

async function remove(req, res) {
  try {
    const { id } = req.params;
    const result = await seasonRepository().delete(parseInt(id));
    res.json({ message: 'Temporada eliminada', result });
  } catch (error) {
    res.status(500).json({ message: 'Error al eliminar temporada', error: error.message });
  }
}

module.exports = { getAll, getById, create, update, remove };
