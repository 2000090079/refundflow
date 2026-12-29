const { loadConfig } = require('./config');
const { createPool } = require('./db');
const { createApp } = require('./app');

const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
const server = createApp({ pool, config }).listen(config.PORT, (err) => {
  if (err) throw err;
  console.log(JSON.stringify({ level: 'info', msg: 'listening', port: config.PORT }));
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close(() => pool.end()));
}
