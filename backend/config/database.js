const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const env = require('./env');

let pgPool = null;
let pgliteDb = null;
let pgliteMutex = Promise.resolve();

function withPgliteLock(fn) {
  const next = pgliteMutex.then(fn, fn);
  pgliteMutex = next.catch(() => {});
  return next;
}

async function initDatabase() {
  if (env.DB_DRIVER === 'postgres' && env.DATABASE_URL) {
    if (!pgPool) {
      const useSsl = !env.DATABASE_URL.includes('localhost') && !env.DATABASE_URL.includes('127.0.0.1');
      pgPool = new Pool({
        connectionString: env.DATABASE_URL,
        ssl: useSsl ? { rejectUnauthorized: false } : false,
        max: 20,
        idleTimeoutMillis: 30000,
      });
      await pgPool.query('SELECT 1');
    }
    return { driver: 'postgres' };
  }

  if (!pgliteDb) {
    const { PGlite } = require('@electric-sql/pglite');
    if (env.PGLITE_DATA_DIR !== ':memory:') {
      fs.mkdirSync(env.PGLITE_DATA_DIR, { recursive: true });
      const stalePid = path.join(env.PGLITE_DATA_DIR, 'postmaster.pid');
      if (fs.existsSync(stalePid)) {
        try {
          fs.unlinkSync(stalePid);
        } catch {
          // Ignore if locked
        }
      }
    }
    pgliteDb = env.PGLITE_DATA_DIR === ':memory:'
      ? new PGlite()
      : new PGlite(env.PGLITE_DATA_DIR);
    await pgliteDb.waitReady;
  }
  return { driver: 'pglite' };
}

async function query(text, params = []) {
  await initDatabase();
  if (pgPool) {
    const res = await pgPool.query(text, params);
    return { rows: res.rows, rowCount: res.rowCount };
  }
  return withPgliteLock(async () => {
    const res = await pgliteDb.query(text, params);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  });
}

async function execRaw(sql) {
  await initDatabase();
  if (pgPool) {
    await pgPool.query(sql);
    return;
  }
  return withPgliteLock(async () => {
    await pgliteDb.exec(sql);
  });
}

async function transaction(fn) {
  await initDatabase();
  if (pgPool) {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const wrappedClient = {
        query: async (text, params = []) => {
          const res = await client.query(text, params);
          return { rows: res.rows, rowCount: res.rowCount };
        },
      };
      const result = await fn(wrappedClient);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return withPgliteLock(async () => {
    return pgliteDb.transaction(async (tx) => {
      const wrappedTx = {
        query: async (text, params = []) => {
          const res = await tx.query(text, params);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      return fn(wrappedTx);
    });
  });
}

async function closeDatabase() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteDb) {
    await pgliteDb.close();
    pgliteDb = null;
  }
}

module.exports = {
  initDatabase,
  query,
  execRaw,
  transaction,
  closeDatabase,
  getDriver: () => (pgPool ? 'postgres' : 'pglite'),
};
