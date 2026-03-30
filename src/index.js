import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { createChargeRepository } from './chargeRepository.js';
import { createApp } from './app.js';
import { createWorker } from './worker.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const repo = createChargeRepository(db);
const fetchImpl = globalThis.fetch.bind(globalThis);

const app = createApp({ repo });
const worker = createWorker({ repo, config, fetchImpl });
worker.start();

const server = app.listen(config.port, () => {
  console.log(`Payments service listening on http://127.0.0.1:${config.port}`);
});

const shutdown = () => {
  worker.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
