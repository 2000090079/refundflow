const { loadConfig } = require('./config');
const { createPool } = require('./db');
const { createApp } = require('./app');
const { createGranite } = require('./ai/granite');

const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
const model = config.WATSONX_API_KEY ? createGranite(config) : null;
const app = createApp({ pool, config, model });
const server = app.listen(config.PORT, (err) => {
  if (err) throw err;
  console.log(JSON.stringify({ level: 'info', msg: 'listening', port: config.PORT, ai: model ? model.model : 'off' }));
  app.locals.pipeline.recover().catch((e) => console.error(JSON.stringify({ level: 'error', msg: 'recovery failed', code: e.code })));
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close(async () => {
    await app.locals.pipeline.idle();
    await pool.end();
  }));
}
