'use strict';
const { EntitySchema } = require('typeorm');

module.exports = new EntitySchema({
  name: 'SeasonSite', tableName: 'season_sites',
  columns: { seasonID: { type: 'int', primary: true }, siteID: { type: 'int', primary: true } },
  relations: {
    season: { type: 'many-to-one', target: 'Season', joinColumn: { name: 'seasonID', foreignKeyConstraintName: 'FK_season_sites_season' }, onDelete: 'CASCADE' },
    site: { type: 'many-to-one', target: 'Site', joinColumn: { name: 'siteID', foreignKeyConstraintName: 'FK_season_sites_site' }, onDelete: 'RESTRICT' },
  },
});
