import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { CONFIG } from '../config/index.js';

let dbInstance: Database.Database | null = null;

export function getDatabase(): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }

  // Ensure database directory exists
  const dbDir = path.dirname(CONFIG.DB_PATH);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  dbInstance = new Database(CONFIG.DB_PATH);
  
  // Pragmas for performance and data integrity
  dbInstance.pragma('journal_mode = WAL');
  dbInstance.pragma('synchronous = NORMAL');
  dbInstance.pragma('foreign_keys = ON');

  runMigrations(dbInstance);

  return dbInstance;
}

function runMigrations(db: Database.Database): void {
  // Create schema_migrations tracking table if not exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT UNIQUE NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const appliedRows = db.prepare('SELECT filename FROM schema_migrations').all() as { filename: string }[];
  const appliedSet = new Set(appliedRows.map(r => r.filename));

  if (!fs.existsSync(CONFIG.MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found at: ${CONFIG.MIGRATIONS_DIR}`);
  }

  const migrationFiles = fs.readdirSync(CONFIG.MIGRATIONS_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  for (const file of migrationFiles) {
    if (!appliedSet.has(file)) {
      const fullPath = path.join(CONFIG.MIGRATIONS_DIR, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      
      const transaction = db.transaction(() => {
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations (filename) VALUES (?)').run(file);
      });
      transaction();
      console.log(`[DB Migration] Applied migration: ${file}`);
    }
  }
}

