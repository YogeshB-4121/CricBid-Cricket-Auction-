const fs = require('fs');
const path = require('path');
const db = require('../config/database');

async function runMigrations() {
  await db.initDatabase();
  const migrationsDir = path.join(__dirname, 'migrations');
  const initialSql = fs.readFileSync(path.join(migrationsDir, '001_initial_schema.sql'), 'utf8');
  await db.execRaw(initialSql);
  return { driver: db.getDriver(), migrated: true };
}

if (require.main === module) {
  runMigrations()
    .then(async (res) => {
      console.log(`[db:migrate] Migrations applied successfully using driver=${res.driver}`);
      await db.closeDatabase();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[db:migrate] Migration failed:', err);
      await db.closeDatabase();
      process.exit(1);
    });
}

module.exports = { runMigrations };
