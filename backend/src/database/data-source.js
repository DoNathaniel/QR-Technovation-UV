'use strict';
const { DataSource } = require('typeorm');
const UserSchema = require('../entities/User');
const SeasonSchema = require('../entities/Season');
const SiteSchema = require('../entities/Site');
const SeasonSiteSchema = require('../entities/SeasonSite');
const UserSiteSchema = require('../entities/UserSite');
const SeasonDateSchema = require('../entities/SeasonDate');
const GuardianSchema = require('../entities/Guardian');
const StudentSchema = require('../entities/Student');
const AttendanceSchema = require('../entities/Attendance');
const TeamSchema = require("../entities/Team");
const TeamMentorSchema = require("../entities/TeamMentor");
const TeamStudentSchema = require("../entities/TeamStudent");
const SensitiveDataMigrationLogSchema = require('../entities/SensitiveDataMigrationLog');
const MentorAttendanceSchema = require('../entities/MentorAttendance');
const AuditMailSchema = require('../entities/AuditMail');
const BulkQrRunSchema = require('../entities/BulkQrRun');
const BulkQrItemSchema = require('../entities/BulkQrItem');
const NotificationPreferenceSchema = require('../entities/NotificationPreference');
const MaintenanceStateSchema = require('../entities/MaintenanceState');
const TeamChecklistSchema = require('../entities/TeamChecklist');
const TeamChecklistRunSchema = require('../entities/TeamChecklistRun');
const TeamChecklistRunItemSchema = require('../entities/TeamChecklistRunItem');

const AppDataSource = new DataSource({
  type: 'mysql',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '3306'),
  username: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'asistencia_db',
  synchronize: true,
  logging: false,
  entities: [UserSchema, SeasonSchema, SiteSchema, SeasonSiteSchema, UserSiteSchema, SeasonDateSchema, GuardianSchema, StudentSchema, AttendanceSchema, TeamSchema, TeamMentorSchema, TeamStudentSchema, SensitiveDataMigrationLogSchema, MentorAttendanceSchema, AuditMailSchema, BulkQrRunSchema, BulkQrItemSchema, NotificationPreferenceSchema, MaintenanceStateSchema, TeamChecklistSchema, TeamChecklistRunSchema, TeamChecklistRunItemSchema],
  migrations: [],
  subscribers: [],
});

module.exports = { AppDataSource };
