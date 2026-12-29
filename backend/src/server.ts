import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db/database.js';
import { seedIfEmpty } from './db/seed.js';
import { LiveEvents } from './live/live-events.js';

const db = openDatabase(config.dbFile);
if (seedIfEmpty(db)) console.log('Created the database and filled it with demo data.');

const live = new LiveEvents();
const server = createApp({ db, live, webRoot: config.webRoot }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`API ready on http://localhost:${config.port}`);
});

const shutdown = () => {
  live.closeAll();
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
