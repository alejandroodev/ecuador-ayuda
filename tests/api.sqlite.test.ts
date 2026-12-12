import { createSqliteDb } from '../src/server/db/sqlite.js';
import { apiSuite } from './api.suite.js';

apiSuite('SQLite', async () => createSqliteDb(':memory:'));
