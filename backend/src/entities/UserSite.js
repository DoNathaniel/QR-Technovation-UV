'use strict';
const { EntitySchema } = require('typeorm');

module.exports = new EntitySchema({
  name: 'UserSite', tableName: 'user_sites',
  columns: { userID: { type: 'int', primary: true }, siteID: { type: 'int', primary: true } },
  relations: {
    user: { type: 'many-to-one', target: 'User', joinColumn: { name: 'userID', foreignKeyConstraintName: 'FK_user_sites_user' }, onDelete: 'CASCADE' },
    site: { type: 'many-to-one', target: 'Site', joinColumn: { name: 'siteID', foreignKeyConstraintName: 'FK_user_sites_site' }, onDelete: 'RESTRICT' },
  },
});
