const express = require('express');
const env = require('./backend/config/env');
const { createServerApp, ensureReady } = require('./backend/server');
const { closeDatabase } = require('./backend/config/database');

const app = express();
const { server, io } = createServerApp(app);

if (require.main === module) {
  const shutdown = async () => {
    io.close();
    await new Promise((resolve) => server.close(resolve));
    await closeDatabase();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  ensureReady()
    .then(() => {
      server.listen(env.PORT, () => {
        console.log(`[${env.APP_NAME}] Server listening on http://localhost:${env.PORT}`);
      });
    })
    .catch(async (err) => {
      console.error('[startup] Fatal error:', err);
      await closeDatabase();
      process.exit(1);
    });
}

module.exports = server;
