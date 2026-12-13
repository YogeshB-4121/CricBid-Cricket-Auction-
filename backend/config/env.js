const os = require('os');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const ROOT_DIR = path.resolve(__dirname, '../..');
const IS_VERCEL = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

// Use an ephemeral CSPRNG secret only when none is supplied in development/testing,
// so no hardcoded weak secret exists in source code.
const fallbackSecret = crypto.randomBytes(32).toString('hex');
const resolvedDbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
const defaultAppUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : `http://localhost:${process.env.PORT || 4000}`);

const env = {
  NODE_ENV: process.env.NODE_ENV || (IS_VERCEL ? 'production' : 'development'),
  IS_VERCEL,
  PORT: Number(process.env.PORT || 4000),
  APP_NAME: process.env.APP_NAME || 'CricBid Arena',
  APP_URL: (process.env.APP_URL || defaultAppUrl).replace(/\/+$/, ''),
  JWT_SECRET: process.env.JWT_SECRET || fallbackSecret,
  COOKIE_SECURE: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : IS_VERCEL,
  DB_DRIVER: resolvedDbUrl ? (process.env.DB_DRIVER || 'postgres') : (process.env.DB_DRIVER || 'pglite'),
  DATABASE_URL: resolvedDbUrl,
  PGLITE_DATA_DIR: process.env.PGLITE_DATA_DIR || (IS_VERCEL ? path.join(os.tmpdir(), 'cricbid-pgdata') : path.join(ROOT_DIR, 'data', 'pgdata')),
  SUPABASE_URL: process.env.SUPABASE_URL || '',
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || '',
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  UPLOAD_DIR: process.env.UPLOAD_DIR || (IS_VERCEL ? path.join(os.tmpdir(), 'cricbid-uploads') : path.join(ROOT_DIR, 'uploads')),
  MAX_UPLOAD_SIZE_BYTES: Number(process.env.MAX_UPLOAD_SIZE_BYTES || 2 * 1024 * 1024),
  ROOT_DIR,
};

module.exports = env;
