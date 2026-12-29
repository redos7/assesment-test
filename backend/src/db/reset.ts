import { config } from '../config.js';
import { openDatabase } from './database.js';
import { clearAll, seed } from './seed.js';

const db = openDatabase(config.dbFile);
clearAll(db);
seed(db);
db.close();
console.log(`Reset ${config.dbFile} to fresh demo data.`);
