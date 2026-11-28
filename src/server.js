import http from 'node:http';
import { config } from './config.js';
import { openDatabase } from './db/database.js';
import { seedIfEmpty } from './db/seed.js';
import { createApp } from './app.js';

const db = openDatabase(config.dbFile);
const seeded = seedIfEmpty(db);
if (seeded) console.log(`Seeded sample data: ${JSON.stringify(seeded)}`);

const server = http.createServer(createApp({ db }));

server.listen(config.port, () => {
  console.log(`PalengkePay is running at http://localhost:${config.port}`);
});

// Close the database cleanly when the process is stopped (Ctrl+C or the host shuts down).
const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
