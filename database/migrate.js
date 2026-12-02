import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const Database = require('../backend/node_modules/better-sqlite3');

const DB_PATH = path.resolve('database/nexsys.db');
const MIGRATIONS_DIR = path.resolve('database/migrations');

export function runAllMigrations() {
  const dbDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT UNIQUE NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const appliedRows = db.prepare('SELECT filename FROM schema_migrations').all();
  const appliedSet = new Set(appliedRows.map((r) => r.filename));

  if (fs.existsSync(MIGRATIONS_DIR)) {
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (!appliedSet.has(file)) {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        db.transaction(() => {
          db.exec(sql);
          db.prepare('INSERT INTO schema_migrations (filename) VALUES (?)').run(file);
        })();
        console.log(`[Migration] Applied ${file}`);
      }
    }
  }

  db.close();
  console.log('[Migration] All migrations up to date.');
}

runAllMigrations();

