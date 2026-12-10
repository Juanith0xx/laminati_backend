import pg from 'pg';
import dotenv from 'dotenv';
import { readFileSync } from 'node:fs';
import { studioPoolOptions } from './studioDatabase.options.mjs';

dotenv.config();
let studioPool;

function getPool() {
  if (!studioPool) {
    const config = studioPoolOptions(process.env, readFileSync);
    if (process.env.STUDIO_DB_SSL_MODE === 'require') {
      console.warn('Studio PostgreSQL: TLS cifrado sin verificación de identidad del servidor. Solo para pruebas controladas.');
    }
    studioPool = new pg.Pool(config);
    studioPool.on('error', error => console.error('Studio PostgreSQL: error de conexión inactiva', error.code || error.name));
  }
  return studioPool;
}

// Lazy pool: a disabled Studio does not need any new variables or connection.
const studioDatabase = {
  query(text, params) { return getPool().query(text, params); },
};
export async function closeStudioDatabase() {
  if (studioPool) { const pool = studioPool; studioPool = undefined; await pool.end(); }
}
export default studioDatabase;
